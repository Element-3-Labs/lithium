//! Server backups: everything a server needs but its media, in one file, on a schedule, to a
//! folder, a share or a storage service; and restoring a whole server from one.

pub mod archive;
pub mod dest;
pub mod restore;
pub mod schedule;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use utoipa::ToSchema;

use crate::AppState;
use crate::metadata::{set_setting, setting};

/// The optional parts of a backup.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, ToSchema, PartialEq, Eq)]
#[schema(as = BackupParts)]
#[serde(default)]
pub struct Parts {
    /// Downloaded subtitles.
    pub subtitles: bool,
    /// Torrent resume state.
    pub torrents: bool,
    /// Posters, backdrops and people pictures.
    pub artwork: bool,
    /// Preview thumbnails.
    pub thumbnails: bool,
    /// Plays, watch progress and ratings.
    pub history: bool,
}

impl Default for Parts {
    fn default() -> Self {
        Self {
            subtitles: true,
            torrents: true,
            artwork: false,
            thumbnails: false,
            history: true,
        }
    }
}

impl Parts {
    /// The data-folder folders these parts add.
    pub fn folders(&self) -> Vec<&'static str> {
        [
            (self.subtitles, "subtitles"),
            (self.torrents, "torrents"),
            (self.artwork, "images"),
            (self.thumbnails, "thumbnails"),
        ]
        .into_iter()
        .filter_map(|(on, folder)| on.then_some(folder))
        .collect()
    }
}

/// The tables the "watch history" part holds.
const HISTORY_TABLES: [&str; 3] = ["plays", "user_item_state", "user_ratings"];

/// The folders a restore replaces; a restored backup brings its own when it has them.
pub const DATA_FOLDERS: [&str; 4] = ["subtitles", "torrents", "images", "thumbnails"];

/// Backup settings, saved as JSON under [`SETTINGS_KEY`]. Secrets are kept apart, sealed.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema, PartialEq)]
#[schema(as = BackupSettings)]
pub struct Settings {
    pub destination: dest::Config,
    pub schedule: schedule::Schedule,
    /// How many of this server's backups to keep at the destination.
    pub keep: u32,
    pub parts: Parts,
}

impl Settings {
    pub fn default_for(data_dir: &Path) -> Self {
        Self {
            destination: dest::Config::Folder {
                path: data_dir.join("backups").to_string_lossy().into_owned(),
            },
            schedule: schedule::Schedule::default(),
            keep: 7,
            parts: Parts::default(),
        }
    }
}

const SETTINGS_KEY: &str = "backup";
/// The archive password, sealed.
const PASSWORD_KEY: &str = "backup_password";
/// The destination's password, secret key or private key, sealed.
const SECRET_KEY: &str = "backup_dest_secret";
/// The last run: [`LastRun`] as JSON.
const LAST_KEY: &str = "backup_last";
/// The last successful run (RFC 3339), for the "no backup for a while" warning.
const LAST_OK_KEY: &str = "backup_last_ok";
/// The day the "no backup for a while" warning was last sent.
const STALE_TOLD_KEY: &str = "notify_backup_stale_day";

pub async fn settings(state: &AppState) -> Result<Settings> {
    Ok(setting(&state.db, SETTINGS_KEY)
        .await?
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| Settings::default_for(&state.data_dir)))
}

/// A sealed value, opened; `None` when unset or unreadable.
async fn secret(state: &AppState, key: &str) -> Result<Option<String>> {
    Ok(setting(&state.db, key)
        .await?
        .and_then(|sealed| state.shares.secrets.open(&sealed).ok()))
}

pub async fn has_secret(state: &AppState, key: &str) -> Result<bool> {
    Ok(setting(&state.db, key).await?.is_some())
}

pub async fn password(state: &AppState) -> Result<Option<String>> {
    secret(state, PASSWORD_KEY).await
}

pub async fn dest_secret(state: &AppState) -> Result<Option<String>> {
    secret(state, SECRET_KEY).await
}

pub async fn has_password(state: &AppState) -> Result<bool> {
    has_secret(state, PASSWORD_KEY).await
}

pub async fn has_dest_secret(state: &AppState) -> Result<bool> {
    has_secret(state, SECRET_KEY).await
}

/// Saves the settings. For each secret, `None` keeps it, `Some("")` removes it.
pub async fn save(
    state: &AppState,
    settings: &Settings,
    password: Option<&str>,
    dest_secret: Option<&str>,
) -> Result<()> {
    set_setting(
        &state.db,
        SETTINGS_KEY,
        Some(&serde_json::to_string(settings)?),
    )
    .await?;
    for (key, value) in [(PASSWORD_KEY, password), (SECRET_KEY, dest_secret)] {
        match value {
            None => {}
            Some("") => set_setting(&state.db, key, None).await?,
            Some(value) => {
                let sealed = state.shares.secrets.seal(value)?;
                set_setting(&state.db, key, Some(&sealed)).await?;
            }
        }
    }
    Ok(())
}

/// The last backup run.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema, PartialEq)]
#[schema(as = BackupRun)]
pub struct LastRun {
    /// When it ended (RFC 3339).
    pub at: String,
    pub ok: bool,
    /// The backup's file name, when it succeeded.
    pub name: Option<String>,
    pub size: Option<u64>,
    /// Why it failed.
    pub error: Option<String>,
}

pub async fn last_run(db: &SqlitePool) -> Result<Option<LastRun>> {
    Ok(setting(db, LAST_KEY)
        .await?
        .and_then(|s| serde_json::from_str(&s).ok()))
}

pub async fn last_ok(db: &SqlitePool) -> Result<Option<chrono::DateTime<chrono::Utc>>> {
    Ok(setting(db, LAST_OK_KEY)
        .await?
        .and_then(|s| chrono::DateTime::parse_from_rfc3339(&s).ok())
        .map(|t| t.to_utc()))
}

/// The last migration applied to the database at `db`.
pub async fn schema(db: &SqlitePool) -> Result<i64> {
    Ok(
        sqlx::query_scalar("SELECT coalesce(max(version), 0) FROM _sqlx_migrations WHERE success")
            .fetch_one(db)
            .await?,
    )
}

/// The last migration this server knows.
pub fn known_schema() -> i64 {
    crate::db::MIGRATOR
        .migrations
        .iter()
        .map(|m| m.version)
        .max()
        .unwrap_or(0)
}

/// A consistent copy of the live database at `out`, taken while the server runs. The parts left
/// out change the copy only (the live database keeps everything): no plays, progress or ratings
/// without history; artwork and thumbnails marked to be made again without their files.
pub async fn snapshot(db: &SqlitePool, out: &Path, parts: &Parts) -> Result<()> {
    if out.exists() {
        std::fs::remove_file(out)?;
    }
    sqlx::query("VACUUM INTO ?")
        .bind(out.to_string_lossy().as_ref())
        .execute(db)
        .await
        .context("cannot copy the database")?;
    let copy = open_file(out).await?;
    if !parts.history {
        for table in HISTORY_TABLES {
            sqlx::query(sqlx::AssertSqlSafe(format!("DELETE FROM {table}")))
                .execute(&copy)
                .await?;
        }
    }
    if !parts.artwork {
        // The files stay behind: a restored server downloads them again from their providers.
        sqlx::query(
            "UPDATE items SET
                poster = CASE WHEN poster_remote IS NOT NULL THEN NULL ELSE poster END,
                backdrop = CASE WHEN backdrop_remote IS NOT NULL THEN NULL ELSE backdrop END,
                artwork_pending = 1
             WHERE poster_remote IS NOT NULL OR backdrop_remote IS NOT NULL",
        )
        .execute(&copy)
        .await?;
    }
    if !parts.thumbnails {
        // Rebuilt by the restored server's analysis.
        sqlx::query("DELETE FROM thumbnails").execute(&copy).await?;
    }
    copy.close().await;
    Ok(())
}

/// A database file opened on its own (snapshots, staged restores), one connection, no WAL.
pub async fn open_file(path: &Path) -> Result<SqlitePool> {
    use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};
    SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(path)
                .journal_mode(SqliteJournalMode::Delete),
        )
        .await
        .with_context(|| format!("cannot open {}", path.display()))
}

/// Checks a database file: SQLite's integrity check, and a schema this server can run.
pub async fn check_database(path: &Path) -> Result<i64, archive::OpenError> {
    use archive::OpenError;
    let damaged = |e: anyhow::Error| OpenError::Damaged(format!("the database: {e:#}"));
    let db = open_file(path).await.map_err(damaged)?;
    let checked: Result<(String, i64)> = async {
        let integrity: String = sqlx::query_scalar("PRAGMA integrity_check")
            .fetch_one(&db)
            .await?;
        Ok((integrity, schema(&db).await?))
    }
    .await;
    db.close().await;
    let (integrity, schema) = checked.map_err(damaged)?;
    if integrity != "ok" {
        return Err(OpenError::Damaged(format!("the database: {integrity}")));
    }
    Ok(schema)
}

/// `lithium-backup-<server>-<id>-<date>.zip`; the short id tells servers sharing a folder apart.
pub fn file_name(server_name: &str, server_id: &str, at: chrono::DateTime<chrono::Utc>) -> String {
    let name: String = server_name
        .chars()
        .map(|c| {
            if c.is_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect();
    let name = name.trim_matches('-');
    let name = if name.is_empty() { "server" } else { name };
    let id: String = server_id
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(8)
        .collect();
    format!("{PREFIX}{name}-{id}-{}.zip", at.format("%Y-%m-%d-%H%M%S"))
}

pub const PREFIX: &str = "lithium-backup-";

/// Whether `name` is a backup this server made, by the short id in its name.
pub fn is_ours(name: &str, server_id: &str) -> bool {
    let id: String = server_id
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(8)
        .collect();
    name.starts_with(PREFIX) && name.ends_with(".zip") && name.contains(&format!("-{id}-"))
}

/// Whether `name` looks like any server's backup (what the list shows).
pub fn is_backup(name: &str) -> bool {
    name.starts_with(PREFIX) && name.ends_with(".zip") && !name.contains('/')
}

/// One backup at the destination.
#[derive(Debug, Clone, Serialize, ToSchema, PartialEq)]
#[schema(as = BackupFile)]
pub struct Listed {
    pub name: String,
    pub size: u64,
    /// When it was written (RFC 3339), from the destination.
    pub modified: Option<String>,
    /// Made by this server.
    pub ours: bool,
}

/// The backups at the destination, newest first.
pub async fn list(state: &AppState) -> Result<Vec<Listed>> {
    let settings = settings(state).await?;
    let dest = dest::open(state, &settings.destination).await?;
    let mut found: Vec<Listed> = dest
        .list()
        .await?
        .into_iter()
        .filter(|f| is_backup(&f.name))
        .map(|f| Listed {
            ours: is_ours(&f.name, &state.identity.server_id),
            name: f.name,
            size: f.size,
            modified: f.modified.map(|t| t.to_rfc3339()),
        })
        .collect();
    // Names end with the date, so the name orders them; the modified time breaks ties.
    found.sort_by(|a, b| b.name.cmp(&a.name).then(b.modified.cmp(&a.modified)));
    Ok(found)
}

/// Fetches a listed backup into a local file under `<data>/backups-tmp`.
pub async fn fetch(state: &AppState, name: &str) -> Result<PathBuf> {
    anyhow::ensure!(is_backup(name), "not a backup name");
    let settings = settings(state).await?;
    let dest = dest::open(state, &settings.destination).await?;
    let local = temp_dir(&state.data_dir)?.join(name);
    dest.fetch(name, &local).await?;
    Ok(local)
}

/// Where backups are built and fetched before they move on.
pub fn temp_dir(data_dir: &Path) -> std::io::Result<PathBuf> {
    let dir = data_dir.join("backups-tmp");
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

/// Unpacks a backup into a fresh folder and checks it whole: every file against the manifest, the
/// database's integrity, and a schema this server knows.
pub async fn open_backup(
    file: &Path,
    into: &Path,
    password: Option<&str>,
) -> Result<archive::Manifest, archive::OpenError> {
    if into.exists() {
        std::fs::remove_dir_all(into)?;
    }
    std::fs::create_dir_all(into)?;
    let (file2, into2, password) = (
        file.to_path_buf(),
        into.to_path_buf(),
        password.map(str::to_owned),
    );
    let manifest =
        tokio::task::spawn_blocking(move || archive::unpack(&file2, &into2, password.as_deref()))
            .await
            .map_err(std::io::Error::other)??;
    let schema = check_database(&into.join(crate::db::DATABASE_FILE_NAME)).await?;
    if schema > known_schema() {
        return Err(archive::OpenError::Newer(manifest.server_version.clone()));
    }
    Ok(manifest)
}

/// Verifies a backup without restoring it; the unpacked copy is removed after.
pub async fn verify(
    state: &AppState,
    file: &Path,
) -> Result<archive::Manifest, archive::OpenError> {
    let password = password(state).await.ok().flatten();
    let into = temp_dir(&state.data_dir)?.join("verify");
    let result = open_backup(file, &into, password.as_deref()).await;
    let _ = std::fs::remove_dir_all(&into);
    result
}

/// Free bytes on the disk holding `path`.
pub fn free_space(path: &Path) -> std::io::Result<u64> {
    fs4::available_space(path)
}

/// One run at a time, scheduled or asked for.
static RUNNING: AtomicBool = AtomicBool::new(false);

pub fn running() -> bool {
    RUNNING.load(Ordering::SeqCst)
}

/// Why a backup was started.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reason {
    Scheduled,
    Asked,
}

/// Starts a backup in the background, unless one runs already. Returns its job id.
pub fn start(state: &AppState, reason: Reason) -> Option<String> {
    if RUNNING.swap(true, Ordering::SeqCst) {
        return None;
    }
    let job = format!("backup-{}", uuid::Uuid::new_v4());
    let (state, id) = (state.clone(), job.clone());
    tokio::spawn(async move {
        state
            .jobs
            .start(&id, "Backup", 1, &[crate::jobs::Control::Cancel]);
        let result = make(&state, &id).await;
        let now = chrono::Utc::now();
        let last = match &result {
            Ok((name, size)) => LastRun {
                at: now.to_rfc3339(),
                ok: true,
                name: Some(name.clone()),
                size: Some(*size),
                error: None,
            },
            Err(e) => LastRun {
                at: now.to_rfc3339(),
                ok: false,
                name: None,
                size: None,
                error: Some(format!("{e:#}")),
            },
        };
        let _ = set_setting(
            &state.db,
            LAST_KEY,
            Some(&serde_json::to_string(&last).unwrap_or_default()),
        )
        .await;
        if result.is_ok() {
            let _ = set_setting(&state.db, LAST_OK_KEY, Some(&now.to_rfc3339())).await;
        }
        // Recorded first: whoever sees the job end or the run stop reads this run.
        state.jobs.finish(
            &id,
            match &result {
                Ok(_) => "done",
                Err(e) if is_cancelled(e) => "cancelled",
                Err(_) => "failed",
            },
        );
        RUNNING.store(false, Ordering::SeqCst);
        match result {
            Ok((name, _)) => {
                tracing::info!(backup = %name, ?reason, "backup done");
            }
            Err(e) if is_cancelled(&e) => {
                tracing::info!(error = format!("{e:#}"), "backup cancelled");
            }
            Err(e) => {
                tracing::warn!(error = format!("{e:#}"), "backup failed");
                crate::notify::sources::problem(&state, "Backup failed", format!("{e:#}")).await;
            }
        }
    });
    Some(job)
}

/// A run stopped from the Activity page.
fn is_cancelled(e: &anyhow::Error) -> bool {
    e.downcast_ref::<std::io::Error>()
        .is_some_and(|e| e.kind() == std::io::ErrorKind::Interrupted)
}

/// Makes one backup and sends it to the destination, then drops the oldest past `keep`.
async fn make(state: &AppState, job: &str) -> Result<(String, u64)> {
    let settings = settings(state).await?;
    let password = password(state).await?;
    let dest = dest::open(state, &settings.destination).await?;
    let tmp = temp_dir(&state.data_dir)?;
    let snapshot_path = tmp.join("snapshot.db");
    let step = |what: &str| state.jobs.step(job, Some(what.to_owned()), 1);

    step("Copying the database");
    snapshot(&state.db, &snapshot_path, &settings.parts).await?;
    let files = archive::files(&state.data_dir, &snapshot_path, &settings.parts)?;
    let size: u64 = files
        .iter()
        .filter_map(|(_, p)| std::fs::metadata(p).ok())
        .map(|m| m.len())
        .sum();
    let free = free_space(&tmp)?;
    anyhow::ensure!(
        free > size,
        "Not enough free space to build the backup: it needs up to {} MB, {} MB are free",
        size / 1_000_000,
        free / 1_000_000
    );

    let (server_name, library_folders) = names(&state.db).await?;
    let now = chrono::Utc::now();
    let name = file_name(&server_name, &state.identity.server_id, now);
    let manifest = archive::Manifest {
        format: archive::FORMAT,
        server_version: crate::VERSION.to_owned(),
        schema: schema(&state.db).await?,
        server_id: state.identity.server_id.clone(),
        server_name,
        created: now.to_rfc3339(),
        encrypted: false,
        parts: settings.parts,
        data_dir: state.data_dir.to_string_lossy().into_owned(),
        library_folders,
        files: vec![],
    };
    let out = tmp.join(&name);
    let built = {
        let (out, state2, job2) = (out.clone(), state.clone(), job.to_owned());
        tokio::task::spawn_blocking(move || {
            let mut left = files.len() as i64;
            archive::write(&out, manifest, &files, password.as_deref(), |file| {
                state2.jobs.step(&job2, Some(file.to_owned()), left);
                left -= 1;
                !state2.jobs.cancelled(&job2)
            })
        })
        .await?
    };
    let _ = std::fs::remove_file(&snapshot_path);
    let sent = match built {
        Ok(_) => {
            step("Sending to the destination");
            dest.put(&out, &name).await
        }
        Err(e) => Err(e.into()),
    };
    let size = std::fs::metadata(&out).map(|m| m.len()).unwrap_or(0);
    let _ = std::fs::remove_file(&out);
    sent?;
    step("Removing old backups");
    if let Err(e) = prune(&dest, &state.identity.server_id, settings.keep).await {
        tracing::warn!(error = format!("{e:#}"), "old backups not removed");
    }
    Ok((name, size))
}

/// The server's current name and its libraries' folders.
async fn names(db: &SqlitePool) -> Result<(String, Vec<String>)> {
    let name: String = sqlx::query_scalar("SELECT name FROM server_identity WHERE id = 'self'")
        .fetch_one(db)
        .await?;
    let folders: Vec<String> =
        sqlx::query_scalar("SELECT DISTINCT path FROM library_folders ORDER BY path")
            .fetch_all(db)
            .await?;
    Ok((name, folders))
}

/// Deletes this server's oldest backups past `keep`; other servers' files are never touched.
pub async fn prune(dest: &dest::Destination, server_id: &str, keep: u32) -> Result<()> {
    let mut ours: Vec<String> = dest
        .list()
        .await?
        .into_iter()
        .map(|f| f.name)
        .filter(|n| is_ours(n, server_id))
        .collect();
    ours.sort();
    let extra = ours.len().saturating_sub(keep.max(1) as usize);
    for name in &ours[..extra] {
        dest.delete(name).await?;
    }
    Ok(())
}

/// Sends the "no backup for a while" warning at most once a day, when backups are scheduled and
/// none succeeded for three intervals.
pub async fn warn_if_stale(state: &AppState) -> Result<()> {
    let settings = settings(state).await?;
    let Some(interval) = settings.schedule.interval() else {
        return Ok(());
    };
    // A server that never backed up counts from its creation.
    let since = match last_ok(&state.db).await? {
        Some(t) => t,
        None => first_seen(&state.db).await?,
    };
    if chrono::Utc::now() - since < interval * 3 {
        return Ok(());
    }
    let today = chrono::Local::now().date_naive().to_string();
    if setting(&state.db, STALE_TOLD_KEY).await?.as_deref() == Some(&today) {
        return Ok(());
    }
    set_setting(&state.db, STALE_TOLD_KEY, Some(&today)).await?;
    crate::notify::sources::problem(
        state,
        "No recent backup",
        format!(
            "The last successful backup is from {}. Check Settings → Backups.",
            since.with_timezone(&chrono::Local).format("%Y-%m-%d")
        ),
    )
    .await;
    Ok(())
}

/// When the server was created, the start of "no backup yet".
pub(crate) async fn first_seen(db: &SqlitePool) -> Result<chrono::DateTime<chrono::Utc>> {
    let created: String =
        sqlx::query_scalar("SELECT created_at FROM server_identity WHERE id = 'self'")
            .fetch_one(db)
            .await?;
    Ok(
        chrono::NaiveDateTime::parse_from_str(&created, "%Y-%m-%d %H:%M:%S")
            .map(|t| t.and_utc())
            .unwrap_or_else(|_| chrono::Utc::now()),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_carry_the_server_and_sort_by_date() {
        let at = chrono::DateTime::parse_from_rfc3339("2026-12-07T03:00:05Z")
            .unwrap()
            .to_utc();
        let name = file_name("Olivier's Mac", "5f1c2a9e-1111-2222", at);
        assert_eq!(
            name,
            "lithium-backup-olivier-s-mac-5f1c2a9e-2026-12-07-030005.zip"
        );
        assert!(is_ours(&name, "5f1c2a9e-1111-2222"));
        assert!(!is_ours(&name, "aaaaaaaa-1111"));
        assert!(is_backup(&name));
        assert!(!is_backup("lithium-backup-../x.zip/y"));
    }
}

#[cfg(test)]
mod snapshot_tests {
    use super::*;

    async fn seeded() -> (tempfile::TempDir, AppState) {
        let dir = tempfile::tempdir().unwrap();
        let state = AppState::open(dir.path()).await.unwrap();
        for statement in [
            "INSERT INTO users (id, username, display_name, password_hash, role, created_at)
             VALUES (1, 'owner', 'Owner', 'h', 'owner', 'x')",
            "INSERT INTO libraries (id, name, kind, created_at) VALUES (1, 'Movies', 'movies', 'x')",
            "INSERT INTO items (id, library_id, kind, title, sort_title, match_key, added_at)
             VALUES (1, 1, 'movie', 'Alien', 'alien', 'alien', 'x')",
            "INSERT INTO user_item_state (user_id, item_id, position) VALUES (1, 1, 60)",
            "INSERT INTO user_ratings (user_id, item_id, rating, rated_at) VALUES (1, 1, 8, 'x')",
        ] {
            sqlx::query(statement).execute(&state.db).await.unwrap();
        }
        (dir, state)
    }

    async fn count(path: &Path, sql: &str) -> i64 {
        let db = open_file(path).await.unwrap();
        let n = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
            .fetch_one(&db)
            .await
            .unwrap();
        db.close().await;
        n
    }

    #[tokio::test]
    async fn snapshot_is_consistent_while_a_writer_runs() {
        let (dir, state) = seeded().await;
        let db = state.db.clone();
        let writer = tokio::spawn(async move {
            for i in 0..200 {
                sqlx::query("INSERT INTO settings (key, value) VALUES (?, 'x')")
                    .bind(format!("k{i}"))
                    .execute(&db)
                    .await
                    .unwrap();
            }
        });
        let out = dir.path().join("snap.db");
        snapshot(&state.db, &out, &Parts::default()).await.unwrap();
        writer.await.unwrap();
        assert_eq!(check_database(&out).await.unwrap(), known_schema());
        assert_eq!(count(&out, "SELECT count(*) FROM user_item_state").await, 1);
        assert_eq!(count(&out, "SELECT count(*) FROM items").await, 1);
    }

    #[tokio::test]
    async fn history_left_out_only_in_the_copy() {
        let (dir, state) = seeded().await;
        let out = dir.path().join("snap.db");
        let parts = Parts {
            history: false,
            ..Parts::default()
        };
        snapshot(&state.db, &out, &parts).await.unwrap();
        for table in HISTORY_TABLES {
            assert_eq!(
                count(&out, &format!("SELECT count(*) FROM {table}")).await,
                0,
                "{table}"
            );
        }
        assert_eq!(count(&out, "SELECT count(*) FROM items").await, 1);
        let live: i64 = sqlx::query_scalar("SELECT count(*) FROM user_item_state")
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert_eq!(live, 1);
    }

    #[tokio::test]
    async fn defaults_and_sealed_secrets() {
        let (_dir, state) = seeded().await;
        let defaults = settings(&state).await.unwrap();
        assert_eq!(defaults, Settings::default_for(&state.data_dir));
        assert_eq!((defaults.keep, defaults.schedule.hour), (7, 3));
        assert_eq!(defaults.parts.folders(), ["subtitles", "torrents"]);
        assert!(!has_password(&state).await.unwrap());

        save(&state, &defaults, Some("hunter22"), Some("s3-secret"))
            .await
            .unwrap();
        assert_eq!(password(&state).await.unwrap().as_deref(), Some("hunter22"));
        assert_eq!(
            dest_secret(&state).await.unwrap().as_deref(),
            Some("s3-secret")
        );
        let stored = setting(&state.db, PASSWORD_KEY).await.unwrap().unwrap();
        assert!(!stored.contains("hunter22"), "kept sealed");
        // None keeps a secret, "" removes it.
        save(&state, &defaults, None, Some("")).await.unwrap();
        assert!(has_password(&state).await.unwrap());
        assert!(!has_dest_secret(&state).await.unwrap());
    }

    #[tokio::test]
    async fn warns_once_a_day_when_backups_stopped() {
        let (_dir, state) = seeded().await;
        let recent = (chrono::Utc::now() - chrono::TimeDelta::days(2)).to_rfc3339();
        set_setting(&state.db, LAST_OK_KEY, Some(&recent))
            .await
            .unwrap();
        warn_if_stale(&state).await.unwrap();
        assert_eq!(
            setting(&state.db, STALE_TOLD_KEY).await.unwrap(),
            None,
            "2 days < 3 intervals"
        );

        let old = (chrono::Utc::now() - chrono::TimeDelta::days(4)).to_rfc3339();
        set_setting(&state.db, LAST_OK_KEY, Some(&old))
            .await
            .unwrap();
        warn_if_stale(&state).await.unwrap();
        let today = chrono::Local::now().date_naive().to_string();
        assert_eq!(
            setting(&state.db, STALE_TOLD_KEY).await.unwrap(),
            Some(today)
        );
    }

    #[tokio::test]
    async fn verify_refuses_newer_schemas_and_damage() {
        let (dir, state) = seeded().await;
        let snap = dir.path().join("snap.db");
        snapshot(&state.db, &snap, &Parts::default()).await.unwrap();
        let files = archive::files(&state.data_dir, &snap, &Parts::default()).unwrap();
        let manifest = archive::Manifest {
            format: archive::FORMAT,
            server_version: "9.9.9".into(),
            schema: 0,
            server_id: state.identity.server_id.clone(),
            server_name: "x".into(),
            created: String::new(),
            encrypted: false,
            parts: Parts::default(),
            data_dir: String::new(),
            library_folders: vec![],
            files: vec![],
        };
        let ok = dir.path().join("ok.zip");
        archive::write(&ok, manifest.clone(), &files, None, |_| true).unwrap();
        verify(&state, &ok).await.unwrap();

        // A newer server's database.
        let db = open_file(&snap).await.unwrap();
        sqlx::query("INSERT INTO _sqlx_migrations (version, description, installed_on, success, checksum, execution_time) VALUES (99999999, 'future', 'x', 1, x'00', 0)")
            .execute(&db)
            .await
            .unwrap();
        db.close().await;
        let newer = dir.path().join("newer.zip");
        archive::write(&newer, manifest.clone(), &files, None, |_| true).unwrap();
        let err = verify(&state, &newer).await.unwrap_err();
        assert!(
            matches!(err, archive::OpenError::Newer(ref v) if v == "9.9.9"),
            "{err}"
        );

        // A database that isn't one.
        std::fs::write(&snap, vec![7u8; 8192]).unwrap();
        let damaged = dir.path().join("damaged.zip");
        archive::write(&damaged, manifest, &files, None, |_| true).unwrap();
        let err = verify(&state, &damaged).await.unwrap_err();
        assert!(matches!(err, archive::OpenError::Damaged(_)), "{err}");
    }
}
