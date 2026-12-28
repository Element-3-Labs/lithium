//! Network shares (SMB 2/3) the server connects to itself, and the file operations every part of
//! the server uses on library paths, local or on a share.
//!
//! A share path is `smb://host[:port]/share[/path]`, stored literally (never percent-decoded) like
//! a local path. Its credentials live in `network_shares`, found by host, port and share name.

pub mod heads;
pub mod loopback;
pub mod secrets;

use std::collections::HashMap;
use std::fmt;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::json;
use smb2::{SmbClient, Tree};
use sqlx::SqlitePool;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

use secrets::Secrets;

use crate::events::EventBus;

/// Connecting to a server.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
/// Silence while waiting for an answer, sized for a NAS spinning its disks up.
const RESPONSE_TIMEOUT: Duration = Duration::from_secs(30);
/// Files open for reading at once, per share.
const READERS: usize = 16;
/// A connection unused this long is closed.
const IDLE: Duration = Duration::from_secs(10 * 60);
/// Test connection and browsing answer within this.
pub const TEST_TIMEOUT: Duration = Duration::from_secs(10);
/// A share open or read slower than this is logged: a NAS waking its disks, or every reader busy.
const SLOW: Duration = Duration::from_secs(2);
/// Bytes per write while copying onto a share.
const CHUNK: usize = 1 << 20;

/// A share address: `smb://host[:port]/share[/path]`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Addr {
    pub host: String,
    pub port: u16,
    pub share: String,
    /// Inside the share, `/`-separated, no leading or trailing slash; empty at the root.
    pub path: String,
}

impl Addr {
    /// Parses and normalises an address; `None` when it isn't one. `.` and `..` segments are
    /// refused, so a path can't climb out of its share.
    pub fn parse(text: &str) -> Option<Addr> {
        let rest = text.trim();
        let rest = rest
            .get(..6)
            .filter(|s| s.eq_ignore_ascii_case("smb://"))
            .map(|_| &rest[6..])?;
        let rest = rest.replace('\\', "/");
        let (authority, path) = rest.split_once('/').unwrap_or((&rest, ""));
        let (host, port) = match authority.rsplit_once(':') {
            // An IPv6 address without a port has colons too.
            Some((host, port)) if !host.contains(':') || host.ends_with(']') => {
                (host, port.parse::<u16>().ok().filter(|p| *p != 0)?)
            }
            _ => (authority, 445),
        };
        if host.is_empty() || host.contains(['@', ' ', '?', '#']) {
            return None;
        }
        let mut segments = path.split('/').filter(|s| !s.is_empty());
        let share = segments.next()?.to_owned();
        let path: Vec<&str> = segments.collect();
        if share == "." || share == ".." || path.iter().any(|s| *s == "." || *s == "..") {
            return None;
        }
        Some(Addr {
            host: host.to_lowercase(),
            port,
            share,
            path: path.join("/"),
        })
    }

    /// The same share, at `path` inside it.
    pub fn at(&self, path: &str) -> Addr {
        Addr {
            path: path.trim_matches('/').to_owned(),
            ..self.clone()
        }
    }

    /// The share's root, `smb://host[:port]/share`.
    pub fn root(&self) -> String {
        self.at("").to_string()
    }
}

impl fmt::Display for Addr {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "smb://{}", self.host)?;
        if self.port != 445 {
            write!(f, ":{}", self.port)?;
        }
        write!(f, "/{}", self.share)?;
        if !self.path.is_empty() {
            write!(f, "/{}", self.path)?;
        }
        Ok(())
    }
}

/// Whether a stored path is on a share.
pub fn is_share(path: &str) -> bool {
    path.get(..6)
        .is_some_and(|s| s.eq_ignore_ascii_case("smb://"))
}

/// What a file-system entry is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Meta {
    pub is_dir: bool,
    pub size: u64,
    /// Last modification, nanoseconds since the epoch (0 when unknown).
    pub mtime_ns: i64,
}

impl Meta {
    fn local(meta: &std::fs::Metadata) -> Meta {
        Meta {
            is_dir: meta.is_dir(),
            size: meta.len(),
            mtime_ns: meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_nanos() as i64),
        }
    }

    fn smb(is_dir: bool, size: u64, modified: smb2::pack::FileTime) -> Meta {
        Meta {
            is_dir,
            size,
            mtime_ns: modified
                .to_system_time()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_nanos() as i64),
        }
    }
}

/// Sign-in details for a share.
#[derive(Clone)]
pub struct Credentials {
    pub username: String,
    pub password: String,
    pub domain: String,
}

impl fmt::Debug for Credentials {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        // Never the password.
        f.debug_struct("Credentials")
            .field("username", &self.username)
            .field("domain", &self.domain)
            .finish_non_exhaustive()
    }
}

/// What the server last saw of a share, in memory since start: when it last answered, its last
/// failure, and whether a check is running.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Health {
    pub answered_at: Option<SystemTime>,
    pub failed: Option<(SystemTime, String)>,
    pub checking: bool,
}

impl Health {
    /// `checking`, `offline` (its last outcome failed), `online`, or `unknown` (unused since start).
    pub fn state(&self) -> &'static str {
        if self.checking {
            return "checking";
        }
        match (&self.answered_at, &self.failed) {
            (answered, Some((failed, _))) if answered.is_none_or(|a| *failed >= a) => "offline",
            (Some(_), _) => "online",
            _ => "unknown",
        }
    }
}

/// Errors that say the share itself is out of reach (not, say, a missing file on it).
pub(super) fn unreachable(e: &io::Error) -> bool {
    matches!(
        e.kind(),
        ErrorKind::TimedOut
            | ErrorKind::ConnectionAborted
            | ErrorKind::ConnectionRefused
            | ErrorKind::ConnectionReset
            | ErrorKind::NotConnected
            | ErrorKind::BrokenPipe
            | ErrorKind::UnexpectedEof
    )
}

/// One signed-in session on a share.
struct Conn {
    id: i64,
    client: tokio::sync::Mutex<SmbClient>,
    tree: Tree,
    /// The client's connection, which pipelines requests: opens on it skip the client lock.
    /// None on a DFS share.
    direct: Option<smb2::client::connection::Connection>,
    readers: Arc<Semaphore>,
    used: Mutex<Instant>,
}

/// The shares the server knows (`network_shares`), their open connections, and the file
/// operations on any library path.
pub struct Shares {
    db: SqlitePool,
    pub secrets: Secrets,
    conns: tokio::sync::Mutex<HashMap<i64, Arc<Conn>>>,
    /// The loopback address media tools read share files through, once listening.
    loopback: Mutex<Option<std::net::SocketAddr>>,
    health: Mutex<HashMap<i64, Health>>,
    events: EventBus,
    /// The first bytes of share files about to play (see [`Shares::warm`]).
    pub heads: heads::Heads,
}

/// A share file open for reading, holding one of its share's reader slots.
pub struct Reader {
    inner: smb2::FileReader,
    _slot: OwnedSemaphorePermit,
    /// Its share path, for the slow-read log.
    path: String,
    /// The share it reads.
    share: i64,
}

impl Reader {
    pub fn size(&self) -> u64 {
        self.inner.size()
    }

    pub async fn read_at(&self, offset: u64, len: u64) -> io::Result<Vec<u8>> {
        let started = Instant::now();
        let read = self.inner.read_at(offset, len).await.map_err(io_error);
        if let Some(ms) = slow(started) {
            tracing::warn!(target: "lithium_server::share", path = %self.path, offset, len, ms, "share read slow");
        }
        read
    }
}

/// The milliseconds since `started`, if over [`SLOW`].
fn slow(started: Instant) -> Option<u64> {
    let took = started.elapsed();
    (took > SLOW).then_some(took.as_millis() as u64)
}

/// An SMB error as an I/O error of the matching kind; never carries credentials.
pub fn io_error(e: smb2::Error) -> io::Error {
    use smb2::ErrorKind as K;
    let kind = match e.kind() {
        K::NotFound => ErrorKind::NotFound,
        K::AccessDenied | K::AuthRequired | K::SigningRequired => ErrorKind::PermissionDenied,
        K::AlreadyExists => ErrorKind::AlreadyExists,
        K::TimedOut => ErrorKind::TimedOut,
        K::ConnectionLost | K::SessionExpired => ErrorKind::ConnectionAborted,
        K::NotADirectory => ErrorKind::NotADirectory,
        K::IsADirectory => ErrorKind::IsADirectory,
        K::DiskFull => ErrorKind::StorageFull,
        _ => ErrorKind::Other,
    };
    io::Error::new(kind, e.to_string())
}

/// Why a share can't be reached, in words an admin can act on.
pub fn reason(e: &io::Error) -> String {
    let text = e.to_string().to_lowercase();
    match e.kind() {
        ErrorKind::TimedOut => "it didn't answer in time".into(),
        ErrorKind::NotFound if text.contains("share") => {
            "that share doesn't exist on the server".into()
        }
        ErrorKind::NotFound => "that folder doesn't exist on the share".into(),
        ErrorKind::PermissionDenied
            if text.contains("logon")
                || text.contains("auth")
                || text.contains("password")
                || text.contains("guest") =>
        {
            "the sign-in failed: check the username and password".into()
        }
        ErrorKind::PermissionDenied => "access was denied".into(),
        ErrorKind::ConnectionRefused => {
            "the server refused the connection (is file sharing on?)".into()
        }
        _ if text.contains("lookup")
            || text.contains("resolve")
            || text.contains("nodename")
            || text.contains("name or service") =>
        {
            "the server can't be found".into()
        }
        _ if text.contains("refused") => {
            "the server refused the connection (is file sharing on?)".into()
        }
        _ => format!("it can't be reached ({e})"),
    }
}

impl Shares {
    pub fn new(db: SqlitePool, data_dir: &Path, events: EventBus) -> Arc<Self> {
        let shares = Arc::new(Self {
            db,
            secrets: Secrets::new(data_dir),
            conns: tokio::sync::Mutex::default(),
            loopback: Mutex::new(None),
            health: Mutex::default(),
            events,
            heads: heads::Heads::default(),
        });
        if let Ok(runtime) = tokio::runtime::Handle::try_current() {
            runtime.spawn(close_idle(Arc::downgrade(&shares)));
        }
        shares
    }

    /// What the server last saw of share `id`.
    pub fn health(&self, id: i64) -> Health {
        self.health
            .lock()
            .expect("health lock")
            .get(&id)
            .cloned()
            .unwrap_or_default()
    }

    /// Changes share `id`'s health; a new state is published as `share.status` (the id only).
    pub fn mark(&self, id: i64, change: impl FnOnce(&mut Health)) {
        let changed = {
            let mut all = self.health.lock().expect("health lock");
            let health = all.entry(id).or_default();
            let before = health.state();
            change(health);
            health.state() != before
        };
        if changed {
            self.events.publish("share.status", json!({ "id": id }));
        }
    }

    /// Records how a call on share `id` went: an answer (even "no such file"), or the share
    /// being out of reach with why.
    pub fn note<T>(&self, id: i64, outcome: &io::Result<T>) {
        match outcome {
            Err(e) if unreachable(e) => {
                self.mark(id, |h| h.failed = Some((SystemTime::now(), reason(e))))
            }
            _ => self.mark(id, |h| h.answered_at = Some(SystemTime::now())),
        }
    }

    /// Opens a session to `addr`'s share with `credentials`, within the connect deadline.
    pub async fn connect(addr: &Addr, credentials: &Credentials) -> io::Result<(SmbClient, Tree)> {
        let config = smb2::ClientConfig {
            addr: format!("{}:{}", addr.host, addr.port),
            timeout: CONNECT_TIMEOUT,
            username: credentials.username.clone(),
            password: credentials.password.clone(),
            domain: credentials.domain.clone(),
            auto_reconnect: true,
            response_timeout: Some(RESPONSE_TIMEOUT),
            ..smb2::ClientConfig::default()
        };
        let connect = async {
            let mut client = SmbClient::connect(config).await.map_err(io_error)?;
            let tree = client.connect_share(&addr.share).await.map_err(io_error)?;
            Ok((client, tree))
        };
        tokio::time::timeout(CONNECT_TIMEOUT + RESPONSE_TIMEOUT, connect)
            .await
            .map_err(|_| io::Error::new(ErrorKind::TimedOut, "no answer"))?
    }

    /// The shares a server offers to `credentials` (disk shares, no admin `$` shares).
    pub async fn list_shares(
        host: &str,
        port: u16,
        credentials: &Credentials,
    ) -> io::Result<Vec<String>> {
        let config = smb2::ClientConfig {
            addr: format!("{host}:{port}"),
            timeout: CONNECT_TIMEOUT,
            username: credentials.username.clone(),
            password: credentials.password.clone(),
            domain: credentials.domain.clone(),
            response_timeout: Some(RESPONSE_TIMEOUT),
            ..smb2::ClientConfig::default()
        };
        let mut client = SmbClient::connect(config).await.map_err(io_error)?;
        let mut names: Vec<String> = client
            .list_shares()
            .await
            .map_err(io_error)?
            .into_iter()
            .map(|s| s.name)
            .collect();
        names.sort_by_key(|n| n.to_lowercase());
        Ok(names)
    }

    /// The stored share `addr` belongs to: its id and sign-in.
    async fn lookup(&self, addr: &Addr) -> io::Result<(i64, Credentials)> {
        let row: Option<(i64, String, String, Option<String>)> = sqlx::query_as(
            "SELECT id, username, domain, secret FROM network_shares
             WHERE lower(host) = lower(?) AND port = ? AND lower(share) = lower(?)",
        )
        .bind(&addr.host)
        .bind(addr.port)
        .bind(&addr.share)
        .fetch_optional(&self.db)
        .await
        .map_err(io::Error::other)?;
        let Some((id, username, domain, secret)) = row else {
            return Err(io::Error::new(
                ErrorKind::NotFound,
                format!("{} isn't one of the server's network shares", addr.root()),
            ));
        };
        let password = match secret {
            Some(secret) => self
                .secrets
                .open(&secret)
                .map_err(|e| io::Error::new(ErrorKind::PermissionDenied, e.to_string()))?,
            None => String::new(),
        };
        Ok((
            id,
            Credentials {
                username,
                password,
                domain,
            },
        ))
    }

    /// The open session for `addr`'s share, connecting when there is none.
    async fn conn(&self, addr: &Addr) -> io::Result<Arc<Conn>> {
        let (id, credentials) = self.lookup(addr).await?;
        let mut conns = self.conns.lock().await;
        if let Some(conn) = conns.get(&id) {
            *conn.used.lock().expect("used lock") = Instant::now();
            return Ok(Arc::clone(conn));
        }
        let connected = Self::connect(addr, &credentials).await;
        if let Err(e) = &connected {
            // Can't sign in or connect at all: out of reach, whatever the error.
            self.mark(id, |h| h.failed = Some((SystemTime::now(), reason(e))));
        }
        let (client, tree) = connected?;
        let direct = (!tree.is_dfs)
            .then(|| client.connection_for(&tree).ok())
            .flatten();
        let conn = Arc::new(Conn {
            id,
            direct,
            client: tokio::sync::Mutex::new(client),
            tree,
            readers: Arc::new(Semaphore::new(READERS)),
            used: Mutex::new(Instant::now()),
        });
        conns.insert(id, Arc::clone(&conn));
        Ok(conn)
    }

    /// Drops the open session of a share, so the next call signs in with its current details.
    pub async fn forget(&self, share_id: i64) {
        self.conns.lock().await.remove(&share_id);
    }

    /// Runs `op` on `addr`'s session; a dropped connection is reopened once.
    async fn with<T, F, Fut>(&self, addr: &Addr, op: F) -> io::Result<T>
    where
        F: Fn(Arc<Conn>) -> Fut,
        Fut: std::future::Future<Output = Result<T, smb2::Error>>,
    {
        let conn = self.conn(addr).await?;
        let outcome = match op(Arc::clone(&conn)).await {
            Err(e)
                if matches!(
                    e.kind(),
                    smb2::ErrorKind::ConnectionLost | smb2::ErrorKind::SessionExpired
                ) =>
            {
                self.forget(conn.id).await;
                op(self.conn(addr).await?).await.map_err(io_error)
            }
            other => other.map_err(io_error),
        };
        // Every share call passes here: real traffic keeps the share's status current.
        self.note(conn.id, &outcome);
        outcome
    }

    pub async fn stat(&self, path: &str) -> io::Result<Meta> {
        let Some(addr) = Addr::parse(path).filter(|_| is_share(path)) else {
            return tokio::fs::metadata(path).await.map(|m| Meta::local(&m));
        };
        if addr.path.is_empty() {
            // The share's root: listing it proves it answers.
            self.list(path).await?;
            return Ok(Meta {
                is_dir: true,
                size: 0,
                mtime_ns: 0,
            });
        }
        self.with(&addr, |conn| {
            let path = addr.path.clone();
            async move {
                let mut tree = conn.tree.clone();
                let info = conn.client.lock().await.stat(&mut tree, &path).await?;
                Ok(Meta::smb(info.is_directory, info.size, info.modified))
            }
        })
        .await
    }

    /// The room on the volume holding `path`, in bytes: (total, available). A share asks its file
    /// server; a local path, this machine.
    pub async fn space(&self, path: &str) -> io::Result<(u64, u64)> {
        let Some(addr) = Addr::parse(path).filter(|_| is_share(path)) else {
            let path = path.to_owned();
            let stats = tokio::task::spawn_blocking(move || fs4::statvfs(path))
                .await
                .map_err(io::Error::other)??;
            return Ok((stats.total_space(), stats.available_space()));
        };
        self.with(&addr, |conn| async move {
            let mut tree = conn.tree.clone();
            let info = conn.client.lock().await.fs_info(&mut tree).await?;
            Ok((info.total_bytes, info.free_bytes))
        })
        .await
    }

    pub async fn exists(&self, path: &str) -> bool {
        self.stat(path).await.is_ok()
    }

    /// The entries of a folder (names and what they are), without `.` and `..`.
    pub async fn list(&self, path: &str) -> io::Result<Vec<(String, Meta)>> {
        let Some(addr) = Addr::parse(path).filter(|_| is_share(path)) else {
            let path = PathBuf::from(path);
            return tokio::task::spawn_blocking(move || {
                std::fs::read_dir(&path)?
                    .flatten()
                    .map(|entry| {
                        // Links are followed, to folders too.
                        let meta = std::fs::metadata(entry.path())?;
                        Ok((
                            entry.file_name().to_string_lossy().into_owned(),
                            Meta::local(&meta),
                        ))
                    })
                    .filter(|r: &io::Result<_>| r.is_ok())
                    .collect()
            })
            .await
            .map_err(io::Error::other)?;
        };
        self.with(&addr, |conn| {
            let path = addr.path.clone();
            async move {
                let mut tree = conn.tree.clone();
                let entries = conn
                    .client
                    .lock()
                    .await
                    .list_directory(&mut tree, &path)
                    .await?;
                Ok(entries
                    .into_iter()
                    .filter(|e| e.name != "." && e.name != "..")
                    .map(|e| (e.name, Meta::smb(e.is_directory, e.size, e.modified)))
                    .collect())
            }
        })
        .await
    }

    /// A whole file, refused above `limit` bytes.
    pub async fn read(&self, path: &str, limit: u64) -> io::Result<Vec<u8>> {
        if !is_share(path) {
            let size = tokio::fs::metadata(path).await?.len();
            if size > limit {
                return Err(io::Error::new(ErrorKind::FileTooLarge, "file too large"));
            }
            return tokio::fs::read(path).await;
        }
        let reader = self.reader(path).await?;
        if reader.size() > limit {
            return Err(io::Error::new(ErrorKind::FileTooLarge, "file too large"));
        }
        let mut out = Vec::with_capacity(reader.size() as usize);
        while (out.len() as u64) < reader.size() {
            let chunk = reader
                .read_at(
                    out.len() as u64,
                    (4 << 20).min(reader.size() - out.len() as u64),
                )
                .await?;
            if chunk.is_empty() {
                break;
            }
            out.extend_from_slice(&chunk);
        }
        Ok(out)
    }

    /// A share file open for positioned reads; waits for a free reader slot.
    /// Reads the first megabyte of share file `path` into memory, when it isn't there yet: it will
    /// start playing without a round trip to the NAS.
    pub async fn warm(&self, path: &str) -> io::Result<()> {
        if !is_share(path) || self.heads.get(path).is_some() {
            return Ok(());
        }
        let reader = self.reader(path).await?;
        let size = reader.size();
        let bytes = reader.read_at(0, heads::HEAD.min(size)).await?;
        self.heads.put(path, size, bytes);
        Ok(())
    }

    pub async fn reader(&self, path: &str) -> io::Result<Reader> {
        let addr = Addr::parse(path)
            .filter(|_| is_share(path))
            .ok_or_else(|| io::Error::new(ErrorKind::InvalidInput, "not a share path"))?;
        let started = Instant::now();
        let conn = self.conn(&addr).await?;
        let connected = started.elapsed();
        let slot = Arc::clone(&conn.readers)
            .acquire_owned()
            .await
            .map_err(io::Error::other)?;
        // Waiting here means every reader slot of the share is taken.
        let slotted = started.elapsed();
        let inner = self
            .with(&addr, |conn| {
                let path = addr.path.clone();
                async move {
                    // A song's open skips the client lock, so it doesn't queue behind a
                    // library's scan; DFS shares keep the client's open, which follows links.
                    match &conn.direct {
                        Some(direct) => {
                            smb2::client::stream::open_file_reader(
                                Arc::new(conn.tree.clone()),
                                direct.clone(),
                                &path,
                            )
                            .await
                        }
                        None => {
                            conn.client
                                .lock()
                                .await
                                .open_file_reader(&conn.tree, &path)
                                .await
                        }
                    }
                }
            })
            .await?;
        if let Some(ms) = slow(started) {
            tracing::warn!(
                target: "lithium_server::share",
                path,
                ms,
                connect_ms = connected.as_millis() as u64,
                slot_wait_ms = (slotted - connected).as_millis() as u64,
                "share open slow"
            );
        }
        Ok(Reader {
            inner,
            _slot: slot,
            path: path.to_owned(),
            share: conn.id,
        })
    }

    /// Writes `data` to `path` safely: to a temporary name next to it, then renamed over it.
    pub async fn write(&self, path: &str, data: &[u8]) -> io::Result<()> {
        if !is_share(path) {
            let tmp = temp_name(path);
            if let Some(dir) = Path::new(path).parent() {
                tokio::fs::create_dir_all(dir).await?;
            }
            tokio::fs::write(&tmp, data).await?;
            return tokio::fs::rename(&tmp, path).await.inspect_err(|_| {
                let _ = std::fs::remove_file(&tmp);
            });
        }
        let addr = share_addr(path)?;
        self.create_dir_all(&parent(path)).await?;
        let tmp = addr.at(&temp_name(&addr.path));
        let written = self
            .with(&addr, |conn| {
                let tmp = tmp.path.clone();
                async move {
                    conn.client
                        .lock()
                        .await
                        .write_file(&conn.tree, &tmp, data)
                        .await
                }
            })
            .await;
        self.finish_write(&addr, &tmp, data.len() as u64, written.map(|_| ()))
            .await
    }

    /// Copies a local file onto a share (or to another local path) under a temporary name, checks
    /// the copy's size, then renames it into place. The source is never touched; a failed copy
    /// leaves nothing under the final name.
    pub async fn copy_in(&self, source: &Path, dest: &str) -> io::Result<u64> {
        let size = tokio::fs::metadata(source).await?.len();
        if !is_share(dest) {
            let tmp = temp_name(dest);
            if let Some(dir) = Path::new(dest).parent() {
                tokio::fs::create_dir_all(dir).await?;
            }
            let copied = tokio::fs::copy(source, &tmp).await;
            let checked = match copied {
                Ok(n) if n == size => tokio::fs::rename(&tmp, dest).await,
                Ok(_) => Err(io::Error::other("the copy came out short")),
                Err(e) => Err(e),
            };
            if checked.is_err() {
                let _ = tokio::fs::remove_file(&tmp).await;
            }
            return checked.map(|()| size);
        }
        let addr = share_addr(dest)?;
        self.create_dir_all(&parent(dest)).await?;
        let tmp = addr.at(&temp_name(&addr.path));
        let conn = self.conn(&addr).await?;
        let written = async {
            use tokio::io::AsyncReadExt;
            let mut writer = conn
                .client
                .lock()
                .await
                .create_file_writer(&conn.tree, &tmp.path)
                .await
                .map_err(io_error)?;
            let mut file = tokio::fs::File::open(source).await?;
            let mut buf = vec![0u8; CHUNK];
            loop {
                let n = file.read(&mut buf).await?;
                if n == 0 {
                    break;
                }
                if let Err(e) = writer.write_chunk(&buf[..n]).await {
                    let _ = writer.abort().await;
                    return Err(io_error(e));
                }
            }
            writer.finish().await.map(|_| ()).map_err(io_error)
        }
        .await;
        self.finish_write(&addr, &tmp, size, written).await?;
        Ok(size)
    }

    /// Checks a temporary file's size, then renames it to its final name (replacing what's
    /// there); on any failure the temporary file is removed and the final name left as it was.
    async fn finish_write(
        &self,
        addr: &Addr,
        tmp: &Addr,
        size: u64,
        written: io::Result<()>,
    ) -> io::Result<()> {
        let checked = match written {
            Ok(()) => match self.stat(&tmp.to_string()).await {
                Ok(meta) if meta.size == size => {
                    self.with(addr, |conn| {
                        let (from, to) = (tmp.path.clone(), addr.path.clone());
                        async move {
                            let options = smb2::RenameOptions::new().replace_if_exists(true);
                            conn.client
                                .lock()
                                .await
                                .rename_with(&conn.tree, &from, &to, options)
                                .await
                        }
                    })
                    .await
                }
                Ok(_) => Err(io::Error::other("the copy on the share came out short")),
                Err(e) => Err(e),
            },
            Err(e) => Err(e),
        };
        if checked.is_err() {
            let _ = self.remove(&tmp.to_string()).await;
        }
        checked
    }

    /// Moves or renames within one place (a local disk, or one share). Refuses an existing target.
    pub async fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        match (is_share(from), is_share(to)) {
            (false, false) => tokio::fs::rename(from, to).await,
            (true, true) => {
                let (a, b) = (share_addr(from)?, share_addr(to)?);
                if a.root() != b.root() {
                    return Err(io::Error::new(
                        ErrorKind::CrossesDevices,
                        "different shares",
                    ));
                }
                if self.exists(to).await {
                    return Err(io::Error::new(
                        ErrorKind::AlreadyExists,
                        "the target exists",
                    ));
                }
                self.with(&a, |conn| {
                    let (from, to) = (a.path.clone(), b.path.clone());
                    async move {
                        conn.client
                            .lock()
                            .await
                            .rename(&conn.tree, &from, &to)
                            .await
                    }
                })
                .await
            }
            _ => Err(io::Error::new(
                ErrorKind::CrossesDevices,
                "between a share and a local disk",
            )),
        }
    }

    pub async fn remove(&self, path: &str) -> io::Result<()> {
        if !is_share(path) {
            return tokio::fs::remove_file(path).await;
        }
        let addr = share_addr(path)?;
        self.with(&addr, |conn| {
            let path = addr.path.clone();
            async move {
                conn.client
                    .lock()
                    .await
                    .delete_file(&conn.tree, &path)
                    .await
            }
        })
        .await
    }

    /// Removes an empty folder.
    pub async fn remove_dir(&self, path: &str) -> io::Result<()> {
        if !is_share(path) {
            return tokio::fs::remove_dir(path).await;
        }
        let addr = share_addr(path)?;
        self.with(&addr, |conn| {
            let path = addr.path.clone();
            async move {
                conn.client
                    .lock()
                    .await
                    .delete_directory(&conn.tree, &path)
                    .await
            }
        })
        .await
    }

    pub async fn create_dir_all(&self, path: &str) -> io::Result<()> {
        if !is_share(path) {
            return tokio::fs::create_dir_all(path).await;
        }
        let addr = share_addr(path)?;
        let mut so_far = String::new();
        for segment in addr.path.split('/').filter(|s| !s.is_empty()) {
            so_far = if so_far.is_empty() {
                segment.to_owned()
            } else {
                format!("{so_far}/{segment}")
            };
            let dir = addr.at(&so_far);
            match self.stat(&dir.to_string()).await {
                Ok(meta) if meta.is_dir => continue,
                Ok(_) => return Err(io::Error::new(ErrorKind::NotADirectory, so_far)),
                Err(e) if e.kind() != ErrorKind::NotFound => return Err(e),
                Err(_) => {}
            }
            let made = self
                .with(&dir, |conn| {
                    let path = dir.path.clone();
                    async move {
                        conn.client
                            .lock()
                            .await
                            .create_directory(&conn.tree, &path)
                            .await
                    }
                })
                .await;
            match made {
                Err(e) if e.kind() != ErrorKind::AlreadyExists => return Err(e),
                _ => {}
            }
        }
        Ok(())
    }

    /// Change notifications for everything under a share folder.
    pub async fn watch(&self, path: &str) -> io::Result<smb2::Watcher> {
        let addr = share_addr(path)?;
        self.with(&addr, |conn| {
            let path = addr.path.clone();
            async move {
                conn.client
                    .lock()
                    .await
                    .watch(&conn.tree, &path, true)
                    .await
            }
        })
        .await
    }

    /// Where media tools read `path`: itself when local, else a loopback address with a token
    /// bound to it that expires in a day. Credentials never appear in it.
    pub fn input(&self, path: &str) -> String {
        if !is_share(path) {
            return path.to_owned();
        }
        let address = *self.loopback.lock().expect("loopback lock");
        let Some(address) = address else {
            // Not listening (tests that never start it): the tool fails on the path, as for a missing file.
            return path.to_owned();
        };
        let expires = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_secs())
            + 24 * 60 * 60;
        let token = self
            .secrets
            .sign(&format!("{expires}\n{path}"))
            .unwrap_or_default();
        let query = url_encode(path);
        format!("http://{address}/smb?e={expires}&t={token}&p={query}")
    }

    /// Records where the loopback listener answers.
    pub fn set_loopback(&self, address: std::net::SocketAddr) {
        *self.loopback.lock().expect("loopback lock") = Some(address);
    }
}

/// A share path parsed, or an error naming it.
fn share_addr(path: &str) -> io::Result<Addr> {
    Addr::parse(path).ok_or_else(|| {
        io::Error::new(
            ErrorKind::InvalidInput,
            format!("not a share address: {path}"),
        )
    })
}

/// The folder a path is in (works for share paths too).
pub fn parent(path: &str) -> String {
    path.rsplit_once('/')
        .map_or(String::new(), |(dir, _)| dir.to_owned())
}

/// A hidden temporary name next to `path`.
fn temp_name(path: &str) -> String {
    let (dir, name) = path.rsplit_once('/').unwrap_or(("", path));
    let tmp = format!(".{name}.lithium-{}.part", uuid::Uuid::new_v4().simple());
    if dir.is_empty() {
        tmp
    } else {
        format!("{dir}/{tmp}")
    }
}

fn url_encode(text: &str) -> String {
    text.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b'/' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// Closes sessions unused for [`IDLE`] that have no file open, every minute.
async fn close_idle(shares: Weak<Shares>) {
    let mut tick = tokio::time::interval(Duration::from_secs(60));
    loop {
        tick.tick().await;
        let Some(shares) = shares.upgrade() else {
            return;
        };
        shares.conns.lock().await.retain(|_, conn| {
            conn.used.lock().expect("used lock").elapsed() < IDLE
                || conn.readers.available_permits() < READERS
        });
    }
}

/// Blocking access to the same operations, for code already running in a blocking thread (scans,
/// tag reading). Never use it on the async runtime's own threads.
#[derive(Clone)]
pub struct Blocking {
    shares: Arc<Shares>,
    runtime: tokio::runtime::Handle,
}

impl Blocking {
    /// Call from async code; the result goes into a blocking thread.
    pub fn new(shares: &Arc<Shares>) -> Self {
        Self {
            shares: Arc::clone(shares),
            runtime: tokio::runtime::Handle::current(),
        }
    }

    /// For unit tests on local files: no database, no shares.
    #[cfg(test)]
    pub(crate) async fn local_only() -> Self {
        let db = sqlx::sqlite::SqlitePoolOptions::new()
            .connect("sqlite::memory:")
            .await
            .expect("memory db");
        Self::new(&Shares::new(db, &std::env::temp_dir(), EventBus::default()))
    }

    pub fn stat(&self, path: &Path) -> io::Result<Meta> {
        let path = path.to_string_lossy();
        if !is_share(&path) {
            return std::fs::metadata(path.as_ref()).map(|m| Meta::local(&m));
        }
        self.runtime.block_on(self.shares.stat(&path))
    }

    /// A folder's entries; an entry whose details can't be read comes with its error.
    pub fn list(&self, path: &Path) -> io::Result<Vec<(String, io::Result<Meta>)>> {
        let text = path.to_string_lossy();
        if !is_share(&text) {
            return Ok(std::fs::read_dir(path)?
                .flatten()
                .map(|entry| {
                    // Links are followed, to folders too.
                    let meta = std::fs::metadata(entry.path()).map(|m| Meta::local(&m));
                    (entry.file_name().to_string_lossy().into_owned(), meta)
                })
                .collect());
        }
        let entries = self.runtime.block_on(self.shares.list(&text))?;
        Ok(entries
            .into_iter()
            .map(|(name, meta)| (name, Ok(meta)))
            .collect())
    }

    /// A file to read and seek, local or on a share.
    pub fn open(&self, path: &Path) -> io::Result<Box<dyn ReadSeek>> {
        let text = path.to_string_lossy();
        if !is_share(&text) {
            return Ok(Box::new(std::fs::File::open(path)?));
        }
        let reader = self.runtime.block_on(self.shares.reader(&text))?;
        Ok(Box::new(ShareFile {
            reader,
            runtime: self.runtime.clone(),
            pos: 0,
            buf: Vec::new(),
            buf_at: 0,
        }))
    }
}

pub trait ReadSeek: io::Read + io::Seek + Send {}
impl<T: io::Read + io::Seek + Send> ReadSeek for T {}

/// A share file as `Read + Seek`, read ahead in 256 KiB pieces.
struct ShareFile {
    reader: Reader,
    runtime: tokio::runtime::Handle,
    pos: u64,
    buf: Vec<u8>,
    buf_at: u64,
}

impl io::Read for ShareFile {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        let end = self.buf_at + self.buf.len() as u64;
        if self.pos < self.buf_at || self.pos >= end {
            if self.pos >= self.reader.size() {
                return Ok(0);
            }
            let len = (256 << 10).min(self.reader.size() - self.pos);
            self.buf = self.runtime.block_on(self.reader.read_at(self.pos, len))?;
            self.buf_at = self.pos;
            if self.buf.is_empty() {
                return Ok(0);
            }
        }
        let from = (self.pos - self.buf_at) as usize;
        let n = out.len().min(self.buf.len() - from);
        out[..n].copy_from_slice(&self.buf[from..from + n]);
        self.pos += n as u64;
        Ok(n)
    }
}

impl io::Seek for ShareFile {
    fn seek(&mut self, to: io::SeekFrom) -> io::Result<u64> {
        let size = self.reader.size() as i64;
        let at = match to {
            io::SeekFrom::Start(n) => n as i64,
            io::SeekFrom::End(n) => size + n,
            io::SeekFrom::Current(n) => self.pos as i64 + n,
        };
        if at < 0 {
            return Err(io::Error::new(
                ErrorKind::InvalidInput,
                "seek before the start",
            ));
        }
        self.pos = at as u64;
        Ok(self.pos)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_opens_and_reads_over_two_seconds_are_slow() {
        assert_eq!(slow(Instant::now()), None);
        let ms = slow(Instant::now() - Duration::from_secs(3)).unwrap();
        assert!((3000..3500).contains(&ms));
    }

    #[test]
    fn addresses_are_parsed_and_normalised() {
        let a = Addr::parse("smb://NAS.local:4450/media/Movies/").unwrap();
        assert_eq!(
            (a.host.as_str(), a.port, a.share.as_str(), a.path.as_str()),
            ("nas.local", 4450, "media", "Movies")
        );
        assert_eq!(a.to_string(), "smb://nas.local:4450/media/Movies");
        assert_eq!(
            Addr::parse("SMB://192.168.1.252/Walter")
                .unwrap()
                .to_string(),
            "smb://192.168.1.252/Walter"
        );
        // Default port omitted; backslashes and doubled slashes cleaned; spaces and % kept as written.
        let b = Addr::parse(r"smb://nas:445/Media\\Films//Le Dîner 100%/").unwrap();
        assert_eq!(b.to_string(), "smb://nas/Media/Films/Le Dîner 100%");
        assert_eq!(b.root(), "smb://nas/Media");
        assert_eq!(Addr::parse(&b.to_string()).unwrap(), b);
        assert_eq!(
            Addr::parse("smb://[fe80::1]:4450/s").unwrap().host,
            "[fe80::1]"
        );
        for bad in [
            "smb://",
            "smb://nas",
            "smb://nas/",
            "smb:///share",
            "smb://nas:0/s",
            "smb://nas:99999/s",
            "smb://u@nas/s",
            "smb://nas/s/../etc",
            "smb://nas/../s",
            "smb://nas/s/./x",
            "/media/movies",
            "http://nas/s",
        ] {
            assert!(Addr::parse(bad).is_none(), "{bad} should be refused");
        }
        assert!(is_share("smb://nas/s/x") && is_share("SMB://nas/s") && !is_share("/smb://"));
        assert_eq!(parent("smb://nas/s/a/b.mkv"), "smb://nas/s/a");
    }

    #[test]
    fn credentials_never_print_the_password() {
        let c = Credentials {
            username: "alice".into(),
            password: "hunter2".into(),
            domain: String::new(),
        };
        assert!(!format!("{c:?}").contains("hunter2"));
    }

    #[test]
    fn temporary_names_stay_hidden_next_to_the_file() {
        let tmp = temp_name("Music/Album/01 Song.flac");
        assert!(tmp.starts_with("Music/Album/.01 Song.flac.lithium-") && tmp.ends_with(".part"));
        assert!(temp_name("a.txt").starts_with(".a.txt.lithium-"));
    }

    #[tokio::test]
    async fn local_writes_go_through_a_temporary_name() {
        let dir = std::env::temp_dir().join(format!("lithium-share-{}", uuid::Uuid::new_v4()));
        let db = sqlx::sqlite::SqlitePoolOptions::new()
            .connect("sqlite::memory:")
            .await
            .unwrap();
        let shares = Shares::new(db, &dir, EventBus::default());
        let file = dir.join("sub/poster.jpg").to_string_lossy().into_owned();
        shares.write(&file, b"one").await.unwrap();
        shares.write(&file, b"two").await.unwrap();
        assert_eq!(std::fs::read(&file).unwrap(), b"two");
        // Nothing left behind but the file.
        assert_eq!(std::fs::read_dir(dir.join("sub")).unwrap().count(), 1);
        let source = dir.join("source.bin");
        std::fs::write(&source, vec![7u8; 3000]).unwrap();
        let dest = dir.join("deep/copy.bin").to_string_lossy().into_owned();
        assert_eq!(shares.copy_in(&source, &dest).await.unwrap(), 3000);
        assert!(source.exists());
        assert_eq!(std::fs::read(&dest).unwrap().len(), 3000);
        std::fs::remove_dir_all(dir).ok();
    }
}

#[cfg(test)]
mod health_tests {
    use super::Health;
    use std::time::{Duration, SystemTime};

    #[test]
    fn a_shares_state_follows_its_last_outcome() {
        let t = SystemTime::now();
        let later = t + Duration::from_secs(5);
        assert_eq!(Health::default().state(), "unknown");
        let online = Health {
            answered_at: Some(t),
            ..Health::default()
        };
        assert_eq!(online.state(), "online");
        let failed = Health {
            answered_at: Some(t),
            failed: Some((later, "gone".into())),
            ..Health::default()
        };
        assert_eq!(failed.state(), "offline");
        let back = Health {
            answered_at: Some(later + Duration::from_secs(1)),
            ..failed.clone()
        };
        assert_eq!(back.state(), "online");
        assert_eq!(
            Health {
                checking: true,
                ..failed
            }
            .state(),
            "checking"
        );
        assert_eq!(
            Health {
                failed: Some((t, "never answered".into())),
                ..Health::default()
            }
            .state(),
            "offline"
        );
    }
}
