//! The embedded torrent engine (librqbit): downloads, progress and seeding limits.

use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::{Arc, Weak};
use std::time::Duration;

use anyhow::{Context, Result, anyhow, bail};
use librqbit::api::TorrentIdOrHash;
use librqbit::{
    AddTorrent, AddTorrentOptions, AddTorrentResponse, ListenerOptions, Session, SessionOptions,
    SessionPersistenceConfig,
};
use serde::Serialize;
use sqlx::SqlitePool;
use utoipa::ToSchema;

use crate::auth::NOW;
use crate::events::EventBus;
use crate::metadata::setting;

pub const SETTING_DIR: &str = "downloads_dir";
pub const SETTING_PORT: &str = "torrent_port";
pub const SETTING_INTERFACE: &str = "torrent_interface";
pub const SETTING_SEED_RATIO: &str = "seed_ratio";
pub const SETTING_SEED_MINUTES: &str = "seed_minutes";
pub const SETTING_MOVIE_TEMPLATE: &str = "import_movie_template";
pub const SETTING_EPISODE_TEMPLATE: &str = "import_episode_template";
pub const SETTING_STREAM_CACHE_DAYS: &str = "stream_cache_days";
pub const SETTING_STREAM_CACHE_GB: &str = "stream_cache_gb";
pub const SETTING_TRACK_TEMPLATE: &str = "import_track_template";
/// The movie's folder is part of the template: "Title (Year)/Title (Year) - Quality".
pub const DEFAULT_MOVIE_TEMPLATE: &str =
    "{movie.title} ({movie.year})/{movie.title} ({movie.year}) - {release.quality}";
pub const DEFAULT_EPISODE_TEMPLATE: &str =
    "{show.title}/{season.number}/E{episode.number} {episode.title}";
pub const DEFAULT_TRACK_TEMPLATE: &str =
    "{artist.name}/{album.title} ({album.year})/{track.number} {track.title}";

/// Network behaviour; tests turn everything off and point at a local peer.
#[derive(Debug, Clone)]
pub struct EngineOptions {
    pub dht: bool,
    pub trackers: bool,
    pub upnp: bool,
    pub initial_peers: Vec<SocketAddr>,
}

impl Default for EngineOptions {
    fn default() -> Self {
        Self {
            dht: true,
            trackers: true,
            upnp: true,
            initial_peers: Vec::new(),
        }
    }
}

/// Download settings with their defaults.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct DownloadSettings {
    pub folder: String,
    pub port: u16,
    /// Only download through this network interface (e.g. a VPN's); none uses any.
    pub interface: Option<String>,
    /// Stop seeding at this share ratio; 0 seeds without a ratio limit.
    pub seed_ratio: f64,
    /// Stop seeding after this many minutes; 0 has no time limit.
    pub seed_minutes: i64,
    /// Where imported movies go in libraries that rename (see `acquire::naming`).
    pub movie_template: String,
    /// Where imported episodes go.
    pub episode_template: String,
    /// Where imported album tracks go.
    pub track_template: String,
    /// Streams unplayed this many days are removed (once their seeding rules are met).
    pub stream_cache_days: i64,
    /// Streams beyond this many GB are removed, least recently played first.
    pub stream_cache_gb: i64,
}

pub async fn settings(db: &SqlitePool, data_dir: &std::path::Path) -> Result<DownloadSettings> {
    let get = |key| setting(db, key);
    Ok(DownloadSettings {
        folder: get(SETTING_DIR)
            .await?
            .unwrap_or_else(|| data_dir.join("downloads").to_string_lossy().into_owned()),
        port: get(SETTING_PORT)
            .await?
            .and_then(|p| p.parse().ok())
            .unwrap_or(6881),
        interface: get(SETTING_INTERFACE).await?,
        seed_ratio: get(SETTING_SEED_RATIO)
            .await?
            .and_then(|r| r.parse().ok())
            .unwrap_or(1.0),
        seed_minutes: get(SETTING_SEED_MINUTES)
            .await?
            .and_then(|m| m.parse().ok())
            .unwrap_or(0),
        movie_template: get(SETTING_MOVIE_TEMPLATE)
            .await?
            .unwrap_or_else(|| DEFAULT_MOVIE_TEMPLATE.into()),
        episode_template: get(SETTING_EPISODE_TEMPLATE)
            .await?
            .unwrap_or_else(|| DEFAULT_EPISODE_TEMPLATE.into()),
        track_template: get(SETTING_TRACK_TEMPLATE)
            .await?
            .unwrap_or_else(|| DEFAULT_TRACK_TEMPLATE.into()),
        stream_cache_days: get(SETTING_STREAM_CACHE_DAYS)
            .await?
            .and_then(|d| d.parse().ok())
            .unwrap_or(3),
        stream_cache_gb: get(SETTING_STREAM_CACHE_GB)
            .await?
            .and_then(|g| g.parse().ok())
            .unwrap_or(50),
    })
}

/// A download as shown to admins.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct Download {
    pub id: i64,
    pub info_hash: String,
    pub name: String,
    pub release_title: Option<String>,
    pub indexer_id: Option<i64>,
    /// queued, downloading, seeding, paused, completed or failed.
    pub state: String,
    pub error: Option<String>,
    pub size: Option<i64>,
    /// 0 to 1.
    pub progress: f64,
    pub downloaded: i64,
    pub uploaded: i64,
    /// Bytes per second.
    pub download_speed: i64,
    pub upload_speed: i64,
    pub eta_seconds: Option<i64>,
    /// Peers connected now, and how many of them have the whole torrent (seeds).
    pub peers: i64,
    pub seeds: i64,
    pub ratio: f64,
    pub added_at: String,
    pub completed_at: Option<String>,
    /// The wanted movie or show it was grabbed for.
    pub wanted_id: Option<i64>,
    pub season: Option<i64>,
    /// Episode numbers; empty with a season means a season pack.
    pub episodes: Vec<i64>,
    /// When its files were imported into the library.
    pub imported_at: Option<String>,
    /// Why the import failed; `POST /downloads/{id}/import` tries again.
    pub import_error: Option<String>,
    /// The library it's imported into; none uses the wanted entry's library.
    pub library_id: Option<i64>,
    /// Where it goes: the library's name and the movie or show, when it has a destination.
    pub library_name: Option<String>,
    pub wanted_title: Option<String>,
}

#[derive(sqlx::FromRow)]
struct Row {
    id: i64,
    info_hash: String,
    name: String,
    source: String,
    release_title: Option<String>,
    indexer_id: Option<i64>,
    size: Option<i64>,
    state: String,
    error: Option<String>,
    added_at: String,
    completed_at: Option<String>,
    wanted_id: Option<i64>,
    season: Option<i64>,
    episodes: Option<sqlx::types::Json<Vec<i64>>>,
    imported_at: Option<String>,
    import_error: Option<String>,
    library_id: Option<i64>,
    /// Only in the list query.
    #[sqlx(default)]
    library_name: Option<String>,
    #[sqlx(default)]
    wanted_title: Option<String>,
}

const ROW: &str = "id, info_hash, name, source, release_title, indexer_id, size, state, error, added_at, completed_at,
    wanted_id, season, episodes, imported_at, import_error, library_id";

/// What to add: a magnet link or the bytes of a .torrent file, with where it came from.
pub struct NewDownload {
    pub source: String,
    pub torrent: Option<axum::body::Bytes>,
    pub release_title: Option<String>,
    pub indexer_id: Option<i64>,
    pub size: Option<i64>,
    /// The indexer's id for the release, remembered with the target.
    pub guid: Option<String>,
    pub target: Option<Target>,
    /// Streams this streaming library's title: added paused, and only the files played are
    /// fetched (see [`Engine::prepare_stream`]).
    pub stream_for: Option<i64>,
}

/// The wanted movie, episodes or season a download is for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Target {
    pub wanted_id: i64,
    pub season: Option<i64>,
    /// Empty with a season: a season pack.
    pub episodes: Vec<i64>,
    /// Import into this library instead of the wanted entry's.
    pub library_id: Option<i64>,
}

/// Turns a magnet link or a `.torrent` URL into what [`Engine::add`] takes.
/// Indexers often answer a `.torrent` link with a redirect to a magnet, so redirects are followed by
/// hand. The indexer's credentials go only to its own host, checked again after a redirect.
pub async fn resolve_link(
    link: &str,
    auth: Option<&super::access::Auth>,
    solver: Option<&str>,
) -> Result<(String, Option<axum::body::Bytes>), AddError> {
    let link = link.trim().to_owned();
    if link.starts_with("magnet:") {
        return Ok((link, None));
    }
    let invalid = || AddError::Invalid("give a magnet link or a .torrent URL".into());
    if !(link.starts_with("http://") || link.starts_with("https://")) {
        return Err(invalid());
    }
    let mut url = reqwest::Url::parse(&link).map_err(|_| invalid())?;
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| AddError::Other(e.into()))?;
    // A few hops at most: a redirect to the file or to a magnet.
    for _ in 0..5 {
        let fetched =
            super::access::get(&client, auth, solver, url.clone(), Duration::from_secs(30))
                .await
                .map_err(|e| AddError::Invalid(format!("cannot fetch the torrent: {e:#}")))?;
        match (fetched.status, fetched.location) {
            (status, Some(next)) if status.is_redirection() => {
                if next.starts_with("magnet:") {
                    return Ok((next, None));
                }
                url = url.join(&next).map_err(|_| invalid())?;
            }
            (status, _) if status.is_success() => return Ok((link, Some(fetched.body))),
            (status, _) => {
                return Err(AddError::Invalid(format!(
                    "cannot fetch the torrent: the site answered {status}"
                )));
            }
        }
    }
    Err(AddError::Invalid(
        "cannot fetch the torrent: too many redirects".into(),
    ))
}

/// The magnet link of a `.torrent` file (its hash, name and trackers): an uploaded file's
/// download source, which a restart can re-add from.
pub fn magnet_of(bytes: &[u8]) -> Result<String, AddError> {
    use percent_encoding::{NON_ALPHANUMERIC, utf8_percent_encode};
    let parsed = librqbit::torrent_from_bytes(bytes)
        .map_err(|e| AddError::Invalid(format!("not a torrent file: {e}")))?;
    let encode =
        |b: &[u8]| utf8_percent_encode(&String::from_utf8_lossy(b), NON_ALPHANUMERIC).to_string();
    let mut magnet = format!("magnet:?xt=urn:btih:{}", parsed.info_hash.as_string());
    if let Some(name) = &parsed.info.data.name {
        magnet += &format!("&dn={}", encode(name.as_ref()));
    }
    for tracker in parsed.iter_announce() {
        magnet += &format!("&tr={}", encode(tracker.as_ref()));
    }
    Ok(magnet)
}

#[derive(Debug, thiserror::Error)]
pub enum AddError {
    #[error("this torrent is already in the downloads")]
    Duplicate,
    #[error("{0}")]
    Invalid(String),
    #[error(transparent)]
    Other(#[from] anyhow::Error),
}

pub struct Engine {
    db: SqlitePool,
    events: EventBus,
    data_dir: PathBuf,
    options: EngineOptions,
    session: tokio::sync::Mutex<Option<Arc<Session>>>,
    /// Why the engine can't run (e.g. the bound interface is missing).
    pub error: std::sync::Mutex<Option<String>>,
    monitor_started: std::sync::atomic::AtomicBool,
    /// Loopback server FFmpeg reads torrent streams from, started on first use.
    stream_server: tokio::sync::OnceCell<super::streaming::StreamServer>,
}

/// A file inside a download.
#[derive(Debug, Clone, serde::Serialize, utoipa::ToSchema)]
pub struct TorrentFile {
    pub index: usize,
    /// Path inside the torrent.
    pub name: String,
    pub size: u64,
    /// A video the player can be given (samples excluded).
    pub video: bool,
}

#[derive(Debug, thiserror::Error)]
pub enum StreamError {
    #[error("no such download")]
    NotFound,
    #[error("still looking for peers: the files aren't known yet")]
    NotReady,
    #[error("this download has no video to play")]
    NoVideo,
    #[error(transparent)]
    Other(#[from] anyhow::Error),
}

impl Engine {
    pub fn new(
        db: SqlitePool,
        events: EventBus,
        data_dir: PathBuf,
        options: EngineOptions,
    ) -> Arc<Self> {
        Arc::new(Self {
            db,
            events,
            data_dir,
            options,
            session: tokio::sync::Mutex::new(None),
            error: std::sync::Mutex::new(None),
            monitor_started: std::sync::atomic::AtomicBool::new(false),
            stream_server: tokio::sync::OnceCell::new(),
        })
    }

    /// The running session, started on first use with the current settings.
    async fn session(self: &Arc<Self>) -> Result<Arc<Session>> {
        let mut slot = self.session.lock().await;
        if let Some(session) = slot.as_ref() {
            return Ok(Arc::clone(session));
        }
        let settings = settings(&self.db, &self.data_dir).await?;
        tokio::fs::create_dir_all(&settings.folder)
            .await
            .with_context(|| format!("cannot create {}", settings.folder))?;
        if let Some(interface) = &settings.interface
            && !interface_exists(interface)
        {
            let message = format!(
                "the network interface {interface} is not available; downloads are stopped so nothing leaks outside it"
            );
            *self.error.lock().expect("engine error lock") = Some(message.clone());
            bail!(message);
        }
        let options = SessionOptions {
            dht: if self.options.dht {
                Some(Default::default())
            } else {
                None
            },
            disable_trackers: !self.options.trackers,
            disable_local_service_discovery: !self.options.dht,
            fastresume: true,
            persistence: Some(SessionPersistenceConfig::Json {
                folder: Some(self.data_dir.join("torrents")),
            }),
            listen: Some(ListenerOptions {
                listen_addr: SocketAddr::from(([0, 0, 0, 0], settings.port)),
                enable_upnp_port_forwarding: self.options.upnp,
                ..Default::default()
            }),
            bind_device_name: settings.interface.clone(),
            ..Default::default()
        };
        let session = Session::new_with_opts(PathBuf::from(&settings.folder), options)
            .await
            .map_err(|e| {
                let message = format!("the torrent engine can't start: {e:#}");
                *self.error.lock().expect("engine error lock") = Some(message.clone());
                anyhow!(message)
            })?;
        *self.error.lock().expect("engine error lock") = None;
        *slot = Some(Arc::clone(&session));
        drop(slot);
        self.start_monitor();
        Ok(session)
    }

    /// Stops the session; the next use starts it again with the current settings.
    pub async fn restart(&self) {
        if let Some(session) = self.session.lock().await.take() {
            session.stop().await;
        }
    }

    /// At server start: resumes the engine when downloads exist, and re-adds queued ones.
    pub async fn resume(self: &Arc<Self>) -> Result<()> {
        let rows: Vec<Row> = sqlx::query_as(&format!(
            "SELECT {ROW} FROM downloads WHERE state NOT IN ('completed', 'failed')"
        ))
        .fetch_all(&self.db)
        .await?;
        if rows.is_empty() {
            return Ok(());
        }
        self.session().await?;
        for row in rows.into_iter().filter(|r| r.state == "queued") {
            let this = Arc::clone(self);
            tokio::spawn(async move {
                let stream: bool =
                    sqlx::query_scalar("SELECT purpose = 'stream' FROM downloads WHERE id = ?")
                        .bind(row.id)
                        .fetch_one(&this.db)
                        .await
                        .unwrap_or(false);
                this.hand_over(row.id, AddTorrent::from_url(row.source), stream)
                    .await
            });
        }
        Ok(())
    }

    /// Records a download and hands it to the engine in the background (a magnet may take a
    /// while to find its details).
    pub async fn add(self: &Arc<Self>, new: NewDownload) -> Result<Download, AddError> {
        let (hash, name, add) = match &new.torrent {
            Some(bytes) => {
                let parsed = librqbit::torrent_from_bytes(bytes)
                    .map_err(|e| AddError::Invalid(format!("not a torrent file: {e}")))?;
                let name = parsed
                    .info
                    .data
                    .name
                    .as_ref()
                    .map(|n| String::from_utf8_lossy(n.as_ref()).into_owned());
                (
                    parsed.info_hash.as_string(),
                    name,
                    AddTorrent::from_bytes(bytes.clone()),
                )
            }
            None => {
                let magnet = librqbit::Magnet::parse(&new.source)
                    .map_err(|_| AddError::Invalid("not a magnet link".into()))?;
                let hash = magnet.as_id20().ok_or_else(|| {
                    AddError::Invalid("the magnet link has no BitTorrent v1 hash".into())
                })?;
                let name = new
                    .source
                    .split("dn=")
                    .nth(1)
                    .map(|n| urlencoding_decode(n.split('&').next().unwrap_or(n)));
                (
                    hash.as_string(),
                    name,
                    AddTorrent::from_url(new.source.clone()),
                )
            }
        };
        self.session().await?;
        let name = name
            .or(new.release_title.clone())
            .unwrap_or_else(|| hash.clone());
        let id: i64 = sqlx::query_scalar(&format!(
            "INSERT INTO downloads (info_hash, name, source, release_title, indexer_id, size, wanted_id, season, episodes,
                library_id, purpose, item_id, added_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, {NOW}) RETURNING id"
        ))
        .bind(&hash)
        .bind(&name)
        .bind(&new.source)
        .bind(&new.release_title)
        .bind(new.indexer_id)
        .bind(new.size)
        .bind(new.target.as_ref().map(|t| t.wanted_id))
        .bind(new.target.as_ref().and_then(|t| t.season))
        .bind(
            new.target
                .as_ref()
                .filter(|t| !t.episodes.is_empty())
                .map(|t| sqlx::types::Json(t.episodes.clone())),
        )
        .bind(new.target.as_ref().and_then(|t| t.library_id))
        .bind(if new.stream_for.is_some() { "stream" } else { "download" })
        .bind(new.stream_for)
        .fetch_one(&self.db)
        .await
        .map_err(|e| if crate::api::session::is_unique_violation(&e) { AddError::Duplicate } else { AddError::Other(e.into()) })?;
        if let Some(target) = &new.target {
            sqlx::query(&format!(
                "INSERT INTO grab_history (wanted_id, info_hash, guid, title, grabbed_at) VALUES (?, ?, ?, ?, {NOW})"
            ))
            .bind(target.wanted_id)
            .bind(&hash)
            .bind(&new.guid)
            .bind(new.release_title.as_deref().unwrap_or(&name))
            .execute(&self.db)
            .await
            .map_err(|e| AddError::Other(e.into()))?;
        }
        let this = Arc::clone(self);
        let add = match add {
            AddTorrent::Url(url) => AddTorrent::Url(url.into_owned().into()),
            AddTorrent::TorrentFileBytes(bytes) => AddTorrent::TorrentFileBytes(bytes),
        };
        let stream = new.stream_for.is_some();
        tokio::spawn(async move { this.hand_over(id, add, stream).await });
        Ok(self
            .get(id)
            .await?
            .ok_or_else(|| anyhow!("download vanished"))?)
    }

    async fn hand_over(self: Arc<Self>, id: i64, add: AddTorrent<'static>, stream: bool) {
        let result = async {
            let session = self.session().await?;
            let options = AddTorrentOptions {
                // A stream fetches nothing until a file is chosen to play.
                paused: stream,
                overwrite: true,
                initial_peers: (!self.options.initial_peers.is_empty()).then(|| self.options.initial_peers.clone()),
                ..Default::default()
            };
            match session.add_torrent(add, Some(options)).await? {
                AddTorrentResponse::Added(_, handle) | AddTorrentResponse::AlreadyManaged(_, handle) => {
                    let size = handle.stats().total_bytes as i64;
                    sqlx::query("UPDATE downloads SET name = coalesce(?, name), size = ?, state = ? WHERE id = ? AND state = 'queued'")
                        .bind(handle.name())
                        .bind(size)
                        .bind(if stream { "paused" } else { "downloading" })
                        .bind(id)
                        .execute(&self.db)
                        .await?;
                    Ok(())
                }
                AddTorrentResponse::ListOnly(_) => bail!("the engine only listed the torrent"),
            }
        }
        .await;
        if let Err(e) = result {
            let _ = sqlx::query("UPDATE downloads SET state = 'failed', error = ? WHERE id = ?")
                .bind(format!("{e:#}"))
                .bind(id)
                .execute(&self.db)
                .await;
        }
    }

    /// The files of a download the engine has metadata for.
    pub async fn torrent_files(self: &Arc<Self>, id: i64) -> Result<Vec<TorrentFile>, StreamError> {
        let (_, handle) = self.handle(id).await?.ok_or(StreamError::NotReady)?;
        handle
            .with_metadata(|m| {
                m.file_infos
                    .iter()
                    .enumerate()
                    .map(|(index, f)| {
                        let name = f.relative_filename.to_string_lossy().into_owned();
                        TorrentFile {
                            index,
                            video: super::streaming::is_video(&name, f.len),
                            name,
                            size: f.len,
                        }
                    })
                    .collect()
            })
            .map_err(|_| StreamError::NotReady)
    }

    /// Gets a download ready to stream `file` (default: its largest video), resuming it if it was
    /// paused or done seeding. Returns the loopback URL FFmpeg reads, and the file.
    pub async fn prepare_stream(
        self: &Arc<Self>,
        id: i64,
        file: Option<usize>,
    ) -> Result<(String, TorrentFile), StreamError> {
        let row: Option<(String, String, String)> =
            sqlx::query_as("SELECT info_hash, state, purpose FROM downloads WHERE id = ?")
                .bind(id)
                .fetch_optional(&self.db)
                .await
                .map_err(anyhow::Error::from)?;
        let (hash, state, purpose) = row.ok_or(StreamError::NotFound)?;
        let files = self.torrent_files(id).await?;
        let chosen = match file {
            Some(index) => files.into_iter().find(|f| f.index == index && f.video),
            None => files.into_iter().filter(|f| f.video).max_by_key(|f| f.size),
        }
        .ok_or(StreamError::NoVideo)?;
        // A stream fetches only the files played.
        if purpose == "stream" {
            self.select_files(id, &[chosen.index]).await?;
        }
        // A queued stream: the engine has it, added paused, but hasn't recorded so yet. Other
        // queued downloads already run there (resuming those fails: "already live").
        if matches!(state.as_str(), "paused" | "completed")
            || (purpose == "stream" && state == "queued")
        {
            self.resume_download(id).await?;
        }
        let engine = Arc::clone(self);
        let server = self
            .stream_server
            .get_or_try_init(|| super::streaming::StreamServer::start(engine))
            .await?;
        Ok((server.url(&hash, chosen.index), chosen))
    }

    /// A streaming reader for one file of a torrent, fetching pieces at the read position first.
    pub async fn open_stream(
        &self,
        info_hash: &str,
        file: usize,
    ) -> Result<super::streaming::Stream> {
        let session = self
            .session
            .lock()
            .await
            .clone()
            .ok_or_else(|| anyhow!("the engine isn't running"))?;
        let key = TorrentIdOrHash::try_from(info_hash).map_err(|_| anyhow!("bad hash"))?;
        let handle = session.get(key).ok_or_else(|| anyhow!("unknown torrent"))?;
        let (len, name) = handle
            .with_metadata(|m| {
                m.file_infos
                    .get(file)
                    .map(|f| (f.len, f.relative_filename.to_string_lossy().into_owned()))
            })?
            .ok_or_else(|| anyhow!("no file {file}"))?;
        let reader = handle.stream(file).await?;
        Ok(super::streaming::Stream {
            reader: Box::pin(reader),
            len,
            name,
        })
    }

    /// A download's files (absolute path, size), from the engine, else from the downloads folder.
    pub async fn files(&self, id: i64) -> Result<Vec<(PathBuf, u64)>> {
        let Some((hash, name)): Option<(String, String)> =
            sqlx::query_as("SELECT info_hash, name FROM downloads WHERE id = ?")
                .bind(id)
                .fetch_optional(&self.db)
                .await?
        else {
            return Ok(Vec::new());
        };
        let session = self.session.lock().await.clone();
        let handle = session.and_then(|s| s.get(TorrentIdOrHash::try_from(hash.as_str()).ok()?));
        if let Some(handle) = handle
            && let Ok(files) = handle.with_metadata(|m| {
                m.file_infos
                    .iter()
                    .map(|f| (handle.output_folder().join(&f.relative_filename), f.len))
                    .collect::<Vec<_>>()
            })
        {
            return Ok(files);
        }
        let root = PathBuf::from(settings(&self.db, &self.data_dir).await?.folder).join(&name);
        let mut files = Vec::new();
        let mut pending = vec![root];
        while let Some(path) = pending.pop() {
            let Ok(meta) = tokio::fs::metadata(&path).await else {
                continue;
            };
            if meta.is_dir() {
                let mut entries = tokio::fs::read_dir(&path).await?;
                while let Some(entry) = entries.next_entry().await? {
                    pending.push(entry.path());
                }
            } else {
                files.push((path, meta.len()));
            }
        }
        Ok(files)
    }

    pub async fn get(&self, id: i64) -> Result<Option<Download>> {
        Ok(self.list().await?.into_iter().find(|d| d.id == id))
    }

    /// Every download with live numbers when the engine runs.
    pub async fn list(&self) -> Result<Vec<Download>> {
        let rows: Vec<Row> = sqlx::query_as(&format!(
            "SELECT {ROW},
                (SELECT l.name FROM wanted w JOIN libraries l ON l.id = coalesce(downloads.library_id, w.library_id)
                 WHERE w.id = downloads.wanted_id) AS library_name,
                (SELECT w.title FROM wanted w WHERE w.id = downloads.wanted_id) AS wanted_title
             FROM downloads ORDER BY id DESC"
        ))
        .fetch_all(&self.db)
        .await?;
        let session = self.session.lock().await.clone();
        Ok(rows
            .into_iter()
            .map(|row| {
                let stats = session.as_ref().and_then(|s| {
                    let key = TorrentIdOrHash::try_from(row.info_hash.as_str()).ok()?;
                    s.get(key).map(|h| h.stats())
                });
                let (total, done, up) = stats.as_ref().map_or((row.size.unwrap_or(0), 0, 0), |s| {
                    (
                        s.total_bytes as i64,
                        s.progress_bytes as i64,
                        s.uploaded_bytes as i64,
                    )
                });
                let finished = matches!(row.state.as_str(), "seeding" | "completed");
                let live = stats.as_ref().and_then(|s| s.live.as_ref());
                let speed = |mbps: f64| (mbps * 1_048_576.0) as i64;
                Download {
                    id: row.id,
                    info_hash: row.info_hash,
                    name: row.name,
                    release_title: row.release_title,
                    indexer_id: row.indexer_id,
                    state: row.state,
                    error: stats.as_ref().and_then(|s| s.error.clone()).or(row.error),
                    size: (total > 0).then_some(total).or(row.size),
                    progress: if finished {
                        1.0
                    } else if total > 0 {
                        done as f64 / total as f64
                    } else {
                        0.0
                    },
                    downloaded: if finished { total } else { done },
                    uploaded: up,
                    download_speed: live.map_or(0, |l| speed(l.download_speed.mbps)),
                    upload_speed: live.map_or(0, |l| speed(l.upload_speed.mbps)),
                    peers: live.map_or(0, |l| l.snapshot.peer_stats.live as i64),
                    seeds: live.map_or(0, |l| l.snapshot.peer_stats.live_seeders as i64),
                    eta_seconds: live.filter(|l| l.download_speed.mbps > 0.0).map(|l| {
                        ((total - done).max(0) as f64 / (l.download_speed.mbps * 1_048_576.0))
                            as i64
                    }),
                    ratio: if total > 0 {
                        up as f64 / total as f64
                    } else {
                        0.0
                    },
                    added_at: row.added_at,
                    completed_at: row.completed_at,
                    wanted_id: row.wanted_id,
                    season: row.season,
                    episodes: row.episodes.map(|e| e.0).unwrap_or_default(),
                    imported_at: row.imported_at,
                    import_error: row.import_error,
                    library_id: row.library_id,
                    library_name: row.library_name,
                    wanted_title: row.wanted_title,
                }
            })
            .collect())
    }

    async fn handle(
        self: &Arc<Self>,
        id: i64,
    ) -> Result<Option<(Arc<Session>, Arc<librqbit::ManagedTorrent>)>> {
        let hash: Option<String> =
            sqlx::query_scalar("SELECT info_hash FROM downloads WHERE id = ?")
                .bind(id)
                .fetch_optional(&self.db)
                .await?;
        let Some(hash) = hash else { return Ok(None) };
        let session = self.session().await?;
        let handle = TorrentIdOrHash::try_from(hash.as_str())
            .ok()
            .and_then(|key| session.get(key));
        Ok(handle.map(|h| (session, h)))
    }

    pub async fn pause(self: &Arc<Self>, id: i64) -> Result<bool> {
        let Some((session, handle)) = self.handle(id).await? else {
            return Ok(false);
        };
        session.pause(&handle).await?;
        sqlx::query("UPDATE downloads SET state = 'paused' WHERE id = ?")
            .bind(id)
            .execute(&self.db)
            .await?;
        Ok(true)
    }

    /// Adds `files` to what download `id` fetches; the others stay skipped. Every file: `None`.
    pub async fn select_files(self: &Arc<Self>, id: i64, files: &[usize]) -> Result<()> {
        let Some((session, handle)) = self.handle(id).await? else {
            return Ok(());
        };
        // The engine checks the data on disk first; a selection can't change meanwhile.
        for _ in 0..300 {
            if !handle.with_state(|s| matches!(s, librqbit::ManagedTorrentState::Initializing(_))) {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        }
        let mut selected: std::collections::HashSet<usize> = handle
            .only_files()
            .unwrap_or_default()
            .into_iter()
            .collect();
        let before = selected.len();
        selected.extend(files.iter().copied());
        if selected.len() != before || handle.only_files().is_none() {
            session.update_only_files(&handle, &selected).await?;
        }
        Ok(())
    }

    /// Fetches every file of download `id` (a stream kept as a whole).
    pub async fn select_all_files(self: &Arc<Self>, id: i64) -> Result<()> {
        let Some((session, handle)) = self.handle(id).await? else {
            return Ok(());
        };
        let count = handle.with_metadata(|m| m.file_infos.len())?;
        session
            .update_only_files(&handle, &(0..count).collect())
            .await?;
        Ok(())
    }

    /// The download of the torrent with this info hash, if any.
    pub async fn id_of(&self, info_hash: &str) -> Result<Option<i64>> {
        Ok(
            sqlx::query_scalar("SELECT id FROM downloads WHERE lower(info_hash) = lower(?)")
                .bind(info_hash)
                .fetch_optional(&self.db)
                .await?,
        )
    }

    pub async fn resume_download(self: &Arc<Self>, id: i64) -> Result<bool> {
        let Some((session, handle)) = self.handle(id).await? else {
            return Ok(false);
        };
        session.unpause(&handle).await?;
        let finished = handle.stats().finished;
        sqlx::query("UPDATE downloads SET state = ? WHERE id = ?")
            .bind(if finished { "seeding" } else { "downloading" })
            .bind(id)
            .execute(&self.db)
            .await?;
        Ok(true)
    }

    /// Removes a download, and its files when asked.
    pub async fn remove(self: &Arc<Self>, id: i64, delete_files: bool) -> Result<bool> {
        let hash: Option<String> =
            sqlx::query_scalar("SELECT info_hash FROM downloads WHERE id = ?")
                .bind(id)
                .fetch_optional(&self.db)
                .await?;
        let Some(hash) = hash else { return Ok(false) };
        if let Ok(session) = self.session().await
            && let Ok(key) = TorrentIdOrHash::try_from(hash.as_str())
            && session.get(key).is_some()
        {
            session.delete(key, delete_files).await?;
        }
        sqlx::query("DELETE FROM downloads WHERE id = ?")
            .bind(id)
            .execute(&self.db)
            .await?;
        Ok(true)
    }

    fn start_monitor(self: &Arc<Self>) {
        if self
            .monitor_started
            .swap(true, std::sync::atomic::Ordering::SeqCst)
        {
            return;
        }
        let weak: Weak<Self> = Arc::downgrade(self);
        tokio::spawn(async move {
            let mut every = tokio::time::interval(Duration::from_secs(2));
            loop {
                every.tick().await;
                let Some(engine) = weak.upgrade() else { return };
                if let Err(e) = engine.tick().await {
                    tracing::warn!(error = format!("{e:#}"), "download monitor failed");
                }
            }
        });
    }

    /// Updates states from the engine, stops seeding at the limits, and reports progress.
    pub async fn tick(&self) -> Result<()> {
        let Some(session) = self.session.lock().await.clone() else {
            return Ok(());
        };
        let settings = settings(&self.db, &self.data_dir).await?;
        let rows: Vec<Row> = sqlx::query_as(&format!(
            "SELECT {ROW} FROM downloads WHERE state IN ('downloading', 'seeding')"
        ))
        .fetch_all(&self.db)
        .await?;
        let mut active = false;
        for row in rows {
            let Ok(key) = TorrentIdOrHash::try_from(row.info_hash.as_str()) else {
                continue;
            };
            let Some(handle) = session.get(key) else {
                continue;
            };
            let stats = handle.stats();
            if let Some(error) = stats.error {
                sqlx::query("UPDATE downloads SET state = 'failed', error = ? WHERE id = ?")
                    .bind(error)
                    .bind(row.id)
                    .execute(&self.db)
                    .await?;
                continue;
            }
            active = true;
            if !stats.finished {
                continue;
            }
            if row.completed_at.is_none() {
                sqlx::query(&format!(
                    "UPDATE downloads SET state = 'seeding', completed_at = {NOW} WHERE id = ?"
                ))
                .bind(row.id)
                .execute(&self.db)
                .await?;
                self.events.publish(
                    "download.completed",
                    serde_json::json!({ "id": row.id, "info_hash": row.info_hash }),
                );
                continue;
            }
            let ratio = if stats.total_bytes > 0 {
                stats.uploaded_bytes as f64 / stats.total_bytes as f64
            } else {
                0.0
            };
            let seeded_minutes: i64 = sqlx::query_scalar(
                "SELECT CAST((julianday('now') - julianday(completed_at)) * 1440 AS INTEGER) FROM downloads WHERE id = ?",
            )
            .bind(row.id)
            .fetch_one(&self.db)
            .await?;
            // shortcut: read per download each tick; a cache would need invalidation on indexer edits.
            let rules: Option<(Option<f64>, Option<i64>)> = match row.indexer_id {
                Some(id) => {
                    sqlx::query_as("SELECT seed_ratio, seed_minutes FROM indexers WHERE id = ?")
                        .bind(id)
                        .fetch_optional(&self.db)
                        .await?
                }
                None => None,
            };
            let global = (settings.seed_ratio, settings.seed_minutes);
            if seeding_done(ratio, seeded_minutes, global, rules.unwrap_or_default()) {
                session.pause(&handle).await?;
                sqlx::query("UPDATE downloads SET state = 'completed' WHERE id = ?")
                    .bind(row.id)
                    .execute(&self.db)
                    .await?;
            }
        }
        if active {
            self.events
                .publish("download.progress", serde_json::json!({}));
        }
        Ok(())
    }
}

/// Whether a finished download may stop seeding. Globally, reaching either limit is enough (0 is no
/// limit). An indexer with its own rules (private trackers) needs every non-zero limit met; its
/// missing values come from the global settings. With no limit at all, it seeds on.
pub fn seeding_done(
    ratio: f64,
    minutes: i64,
    (global_ratio, global_minutes): (f64, i64),
    indexer: (Option<f64>, Option<i64>),
) -> bool {
    if indexer == (None, None) {
        return (global_ratio > 0.0 && ratio >= global_ratio)
            || (global_minutes > 0 && minutes >= global_minutes);
    }
    let need_ratio = indexer.0.unwrap_or(global_ratio);
    let need_minutes = indexer.1.unwrap_or(global_minutes);
    (need_ratio > 0.0 || need_minutes > 0) && ratio >= need_ratio && minutes >= need_minutes
}

/// Whether a network interface with this name exists.
fn interface_exists(name: &str) -> bool {
    // shortcut: checks the name only; a full kill switch would also watch the interface go down while running.
    std::fs::read_dir("/sys/class/net")
        .map(|mut d| d.any(|e| e.is_ok_and(|e| e.file_name() == name)))
        .unwrap_or(false)
        || std::process::Command::new("ifconfig")
            .arg(name)
            .output()
            .is_ok_and(|o| o.status.success())
}

/// Percent-decoding for magnet display names.
fn urlencoding_decode(text: &str) -> String {
    let bytes = text.replace('+', " ").into_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let Ok(byte) =
                u8::from_str_radix(std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or(""), 16)
        {
            out.push(byte);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::seeding_done;

    #[test]
    fn seeding_rules() {
        let global = (1.0, 0);
        // Globally, either limit is enough; 0 is no limit.
        assert!(seeding_done(1.0, 5, global, (None, None)));
        assert!(!seeding_done(0.5, 9999, global, (None, None)));
        assert!(!seeding_done(50.0, 9999, (0.0, 0), (None, None)));
        assert!(seeding_done(0.1, 60, (2.0, 60), (None, None)));
        // A private tracker asking for ratio 1 and 72 h: both are needed.
        let private = (Some(1.0), Some(72 * 60));
        assert!(!seeding_done(2.0, 60, global, private));
        assert!(!seeding_done(0.5, 80 * 60, global, private));
        assert!(seeding_done(1.0, 72 * 60, global, private));
        // Only a time is set: the global ratio still has to be met too.
        assert!(!seeding_done(0.2, 72 * 60, global, (None, Some(72 * 60))));
        assert!(seeding_done(1.0, 72 * 60, global, (None, Some(72 * 60))));
        // Nothing required anywhere: seed on.
        assert!(!seeding_done(9.0, 9999, (0.0, 0), (Some(0.0), None)));
    }

    #[test]
    fn decodes_magnet_names() {
        assert_eq!(
            super::urlencoding_decode("The+Matrix%20%281999%29"),
            "The Matrix (1999)"
        );
    }

    #[test]
    fn torrent_files_become_magnets() {
        let mut file = b"d8:announce20:http://t.example/ann4:infod6:lengthi1e4:name5:a b&c12:piece lengthi16384e6:pieces20:".to_vec();
        file.extend([7u8; 20]);
        file.extend(b"ee");
        let magnet = super::magnet_of(&file).unwrap();
        assert!(magnet.starts_with("magnet:?xt=urn:btih:"), "{magnet}");
        assert!(
            magnet.ends_with("&dn=a%20b%26c&tr=http%3A%2F%2Ft%2Eexample%2Fann"),
            "{magnet}"
        );
        assert_eq!(
            librqbit::Magnet::parse(&magnet).unwrap().as_id20(),
            Some(librqbit::torrent_from_bytes(&file).unwrap().info_hash)
        );
        assert!(super::magnet_of(b"not a torrent").is_err());
    }
}
