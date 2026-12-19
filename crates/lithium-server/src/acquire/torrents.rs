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

/// A download with no peer for this long is stalled: its row says so and admins are told.
pub const STALLED_MINUTES: i64 = 30;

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
pub const SETTING_SPEED_LIMITED: &str = "torrent_speed_limited";
pub const SETTING_DOWNLOAD_LIMIT: &str = "torrent_download_limit";
pub const SETTING_UPLOAD_LIMIT: &str = "torrent_upload_limit";
pub const SETTING_MAX_ACTIVE: &str = "torrent_max_active";
pub const SETTING_LIMIT_SCHEDULE: &str = "torrent_limit_schedule";
pub const SETTING_SPEED_SCHEDULE: &str = "torrent_speed_schedule";
pub const SETTING_WATCH_FOLDER: &str = "torrent_watch_folder";
pub const SETTING_MIN_FREE_GB: &str = "torrent_min_free_gb";
pub const SETTING_REMOVE_WHEN_DONE: &str = "torrent_remove_when_done";
pub const SETTING_RSS_MINUTES: &str = "monitor_rss_minutes";
/// Allowed minutes between checks of the indexers' recent releases.
pub const RSS_MINUTES: std::ops::RangeInclusive<i64> = 5..=1440;
/// The movie's folder is part of the template: "Title (Year)/Title (Year) - Quality".
pub const DEFAULT_MOVIE_TEMPLATE: &str =
    "{movie.title} ({movie.year})/{movie.title} ({movie.year}) - {release.quality}";
pub const DEFAULT_EPISODE_TEMPLATE: &str =
    "{show.title}/Season {season.number}/E{episode.number} {episode.title}";
pub const DEFAULT_TRACK_TEMPLATE: &str =
    "{artist.name}/{album.title} ({album.year})/{track.number} {track.title}";

/// Network behaviour; tests turn everything off and point at a local peer. The e2e servers run with
/// `LITHIUM_TORRENT_LOCAL` set: no DHT, local discovery or router port, only the torrents' trackers.
#[derive(Debug, Clone)]
pub struct EngineOptions {
    pub dht: bool,
    pub trackers: bool,
    pub upnp: bool,
    pub initial_peers: Vec<SocketAddr>,
}

impl Default for EngineOptions {
    fn default() -> Self {
        let public = std::env::var_os("LITHIUM_TORRENT_LOCAL").is_none();
        Self {
            dht: public,
            trackers: true,
            upnp: public,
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
    /// Whether the speed limits below apply ("Limit speed" on the Downloads page).
    pub speed_limited: bool,
    /// KB/s, while limited.
    pub download_limit: u32,
    /// KB/s, while limited.
    pub upload_limit: u32,
    /// At most this many downloads run at once; the others wait. 0: no limit.
    pub max_active: i64,
    /// Follow `speed_schedule`, hour by hour.
    pub limit_schedule: bool,
    /// The week, an hour per letter from Monday 00:00 (168): F full speed, L limited speed
    /// ("Limit speed" on), O no transfer (everything waits).
    pub speed_schedule: String,
    /// .torrent files saved here are added on their own (no library), then renamed `.added`.
    pub watch_folder: Option<String>,
    /// Downloads wait while the downloads folder has less free space than this, in GB. 0: off.
    pub min_free_gb: i64,
    /// A download that finished seeding and is in a library leaves the list (files kept).
    pub remove_when_done: bool,
    /// Minutes between checks of the indexers' recent releases for wanted items.
    pub rss_minutes: i64,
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
        speed_limited: get(SETTING_SPEED_LIMITED).await?.as_deref() == Some("true"),
        download_limit: get(SETTING_DOWNLOAD_LIMIT)
            .await?
            .and_then(|l| l.parse().ok())
            .unwrap_or(2048),
        upload_limit: get(SETTING_UPLOAD_LIMIT)
            .await?
            .and_then(|l| l.parse().ok())
            .unwrap_or(512),
        max_active: get(SETTING_MAX_ACTIVE)
            .await?
            .and_then(|m| m.parse().ok())
            .unwrap_or(3),
        limit_schedule: get(SETTING_LIMIT_SCHEDULE).await?.as_deref() == Some("true"),
        speed_schedule: get(SETTING_SPEED_SCHEDULE)
            .await?
            .filter(|s| valid_schedule(s))
            .unwrap_or_else(|| "F".repeat(WEEK_HOURS)),
        watch_folder: get(SETTING_WATCH_FOLDER).await?,
        min_free_gb: get(SETTING_MIN_FREE_GB)
            .await?
            .and_then(|g| g.parse().ok())
            .unwrap_or(5),
        remove_when_done: get(SETTING_REMOVE_WHEN_DONE).await?.as_deref() == Some("true"),
        rss_minutes: rss_minutes(db).await?,
    })
}

/// Minutes between checks of the indexers' recent releases: 15 unless set.
pub async fn rss_minutes(db: &SqlitePool) -> Result<i64> {
    Ok(setting(db, SETTING_RSS_MINUTES)
        .await?
        .and_then(|m| m.parse().ok())
        .filter(|m| RSS_MINUTES.contains(m))
        .unwrap_or(15))
}

/// Hours in a speed schedule: a week.
pub const WEEK_HOURS: usize = 168;

/// A schedule has an F, L or O for each hour of the week.
pub fn valid_schedule(schedule: &str) -> bool {
    schedule.len() == WEEK_HOURS && schedule.bytes().all(|b| matches!(b, b'F' | b'L' | b'O'))
}

/// The schedule's letter for an hour of the week (0: Monday 00:00).
pub fn schedule_mode(schedule: &str, hour: usize) -> u8 {
    schedule.as_bytes()[hour % WEEK_HOURS]
}

/// The next hour of the week (after `hour`) whose mode differs; none when the week is all one.
pub fn schedule_change(schedule: &str, hour: usize) -> Option<usize> {
    let now = schedule_mode(schedule, hour);
    (1..WEEK_HOURS)
        .map(|ahead| (hour + ahead) % WEEK_HOURS)
        .find(|&h| schedule_mode(schedule, h) != now)
}

/// The hour of the week it is on the server.
pub fn week_hour() -> usize {
    use chrono::{Datelike, Timelike};
    let now = chrono::Local::now();
    now.weekday().num_days_from_monday() as usize * 24 + now.hour() as usize
}

impl DownloadSettings {
    /// The engine's limits in bytes per second: none unless limited (0 KB/s is no limit too).
    pub fn limits(&self) -> librqbit::limits::LimitsConfig {
        let bps = |kbps: u32| {
            std::num::NonZeroU32::new(kbps.saturating_mul(1024)).filter(|_| self.speed_limited)
        };
        librqbit::limits::LimitsConfig {
            download_bps: bps(self.download_limit),
            upload_bps: bps(self.upload_limit),
        }
    }
}

/// A download as shown to admins.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct Download {
    pub id: i64,
    pub info_hash: String,
    pub name: String,
    pub release_title: Option<String>,
    pub indexer_id: Option<i64>,
    /// The indexer it was grabbed from; none when added by hand or its indexer was removed.
    pub indexer_name: Option<String>,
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
    /// The poster (or album cover) of the title it's for, when known.
    pub poster_url: Option<String>,
    /// What a finished download seeds towards.
    pub seed_goal: Option<SeedGoal>,
    /// Its place in line (1 first) while it waits for a free slot.
    pub queue_place: Option<i64>,
    /// Its position (0 first) among the unfinished downloads, the order they run in.
    pub queue_position: Option<i64>,
    /// It has a video or music the player can play (false while its files aren't known).
    pub playable: bool,
    /// How long it has found no peer, once that's 30 minutes or more.
    pub stalled_minutes: Option<i64>,
    /// Its indexer lets it play while it downloads (see `Indexer::allow_streaming`).
    pub streaming_allowed: bool,
    /// Done sharing and in a library: its files were deleted from the downloads folder.
    pub files_removed: bool,
    /// It runs now, past the queue's limit, without taking a slot.
    pub start_now: bool,
    /// Its own caps in KB/s; none: only the global limits (and its indexer's upload cap).
    pub download_limit: Option<i64>,
    pub upload_limit: Option<i64>,
    /// Its own sharing goal (ratio 0: none; minutes 0: none); both none: its indexer's, else the
    /// Downloads settings'.
    pub seed_ratio: Option<f64>,
    pub seed_minutes: Option<i64>,
}

/// What a finished download seeds towards: a share ratio and/or a time (0: none).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct SeedGoal {
    pub ratio: f64,
    pub minutes: i64,
    /// Both are needed (an indexer's rules); otherwise either is enough.
    pub both: bool,
    pub seeded_minutes: i64,
}

/// The rules above the Downloads settings: a download's own goal when it has one (either limit is
/// enough), else its indexer's, with whether both of the indexer's limits are needed.
pub fn goal_rules(
    own: (Option<f64>, Option<i64>),
    indexer: (Option<f64>, Option<i64>),
    indexer_both: bool,
) -> ((Option<f64>, Option<i64>), bool) {
    if own != (None, None) {
        (own, false)
    } else {
        (indexer, indexer_both)
    }
}

/// The goal from the global settings and an indexer's own rules (see [`seeding_done`]).
/// `indexer` is the layer above the settings: see [`goal_rules`].
pub fn seed_goal(
    (global_ratio, global_minutes): (f64, i64),
    indexer: (Option<f64>, Option<i64>),
    indexer_both: bool,
    seeded_minutes: i64,
) -> SeedGoal {
    let own = indexer != (None, None);
    SeedGoal {
        ratio: indexer.0.unwrap_or(global_ratio),
        minutes: indexer.1.unwrap_or(global_minutes),
        both: own && indexer_both,
        seeded_minutes,
    }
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
    files_removed_at: Option<String>,
    /// Only in the list query.
    #[sqlx(default)]
    library_name: Option<String>,
    #[sqlx(default)]
    wanted_title: Option<String>,
    #[sqlx(default)]
    poster_url: Option<String>,
    #[sqlx(default)]
    indexer_name: Option<String>,
    #[sqlx(default)]
    indexer_seed_ratio: Option<f64>,
    #[sqlx(default)]
    indexer_seed_minutes: Option<i64>,
    #[sqlx(default)]
    indexer_seed_both: bool,
    #[sqlx(default)]
    seeded_minutes: Option<i64>,
    #[sqlx(default)]
    queue_order: Option<i64>,
    #[sqlx(default)]
    stalled_minutes: Option<i64>,
    #[sqlx(default)]
    streaming_forbidden: bool,
    #[sqlx(default)]
    start_now: bool,
    #[sqlx(default)]
    own_download_limit: Option<i64>,
    #[sqlx(default)]
    own_upload_limit: Option<i64>,
    #[sqlx(default)]
    own_seed_ratio: Option<f64>,
    #[sqlx(default)]
    own_seed_minutes: Option<i64>,
}

const ROW: &str = "id, info_hash, name, source, release_title, indexer_id, size, state, error, added_at, completed_at,
    wanted_id, season, episodes, imported_at, import_error, library_id, files_removed_at";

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
    /// Whether peers can reach the torrent port through the router.
    pub port: std::sync::Mutex<super::ports::PortStatus>,
    /// Wakes port forwarding (the port or the session changed).
    port_wake: Arc<tokio::sync::Notify>,
    ports_started: std::sync::atomic::AtomicBool,
    /// Downloads wait: the downloads folder is under its minimum free space.
    pub low_disk: std::sync::atomic::AtomicBool,
    /// The schedule's mode at the last check (none: no schedule).
    schedule_mode: std::sync::Mutex<Option<u8>>,
    /// The schedule says no transfer now.
    pub scheduled_off: std::sync::atomic::AtomicBool,
    /// One round of [`Engine::automate`] at a time (the monitor's and a direct call can meet).
    automating: tokio::sync::Mutex<()>,
    /// Stalled downloads already announced (once each, until they recover).
    stalled_announced: std::sync::Mutex<std::collections::HashSet<i64>>,
}

/// The engine's id for a torrent, from its info hash. Left to choose, the engine gives two torrents
/// added at the same moment the same id, and takes the second for the first.
fn engine_id(info_hash: &str) -> Option<usize> {
    // 60 bits: the engine's own ids are the highest plus one, which mustn't overflow.
    u64::from_str_radix(info_hash.get(..15)?, 16)
        .ok()
        .map(|id| id as usize)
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
    /// Music the player can be given.
    pub audio: bool,
}

/// A download's details: its files, trackers and where it is.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct DownloadDetails {
    /// Empty until the engine has the torrent's details (a magnet looking for peers).
    pub files: Vec<DownloadFile>,
    pub trackers: Vec<String>,
    pub info_hash: String,
    /// The magnet link or `.torrent` URL it was added from.
    pub source: String,
    /// The folder its files are in.
    pub folder: Option<String>,
    pub added_at: String,
    pub completed_at: Option<String>,
}

/// A file of a download, with how much of it is there.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct DownloadFile {
    pub index: usize,
    /// Path inside the torrent.
    pub name: String,
    pub size: u64,
    /// Bytes downloaded.
    pub done: u64,
    /// Fetched (unticked files are skipped).
    pub wanted: bool,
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
            port: std::sync::Mutex::new(super::ports::PortStatus::new(
                0,
                super::ports::PortState::Checking,
            )),
            port_wake: Arc::new(tokio::sync::Notify::new()),
            ports_started: std::sync::atomic::AtomicBool::new(false),
            low_disk: std::sync::atomic::AtomicBool::new(false),
            schedule_mode: std::sync::Mutex::new(None),
            scheduled_off: std::sync::atomic::AtomicBool::new(false),
            automating: tokio::sync::Mutex::new(()),
            stalled_announced: std::sync::Mutex::new(std::collections::HashSet::new()),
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
                // Lithium forwards the port itself, to report how it went (see `ports`).
                enable_upnp_port_forwarding: false,
                ..Default::default()
            }),
            bind_device_name: settings.interface.clone(),
            ratelimits: settings.limits(),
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
        self.start_port_forwarding();
        // The engine doesn't save torrents' own upload caps: add the capped ones again.
        self.spawn_reapply_caps(None);
        Ok(session)
    }

    /// Runs [`Engine::reapply_caps`] in the background.
    pub fn spawn_reapply_caps(self: &Arc<Self>, indexer: Option<i64>) {
        let this = Arc::clone(self);
        tokio::spawn(async move {
            if let Err(e) = this.reapply_caps(indexer).await {
                tracing::warn!(
                    error = format!("{e:#}"),
                    "indexers' upload caps not applied"
                );
            }
        });
    }

    /// A download's own caps and its indexer's upload cap, as the engine's per-torrent limits.
    async fn own_limits(&self, id: i64) -> Result<librqbit::limits::LimitsConfig> {
        let caps: Option<(Option<i64>, Option<i64>, Option<i64>)> = sqlx::query_as(
            "SELECT d.download_limit, d.upload_limit, (SELECT upload_limit FROM indexers WHERE id = d.indexer_id)
             FROM downloads d WHERE d.id = ?",
        )
        .bind(id)
        .fetch_optional(&self.db)
        .await?;
        let (down, up, indexer_up) = caps.unwrap_or_default();
        let bps = |kbps: Option<i64>| {
            kbps.and_then(|k| {
                std::num::NonZeroU32::new(u32::try_from(k).unwrap_or(u32::MAX).saturating_mul(1024))
            })
        };
        Ok(librqbit::limits::LimitsConfig {
            upload_bps: bps(lower_cap(up, indexer_up)),
            download_bps: bps(down),
        })
    }

    /// Adds again the downloads not done yet of `indexer` (or, with none, of every indexer with an
    /// upload cap), so the engine runs them with their indexer's current cap. Their files are
    /// checked again first.
    pub async fn reapply_caps(self: &Arc<Self>, indexer: Option<i64>) -> Result<()> {
        let ids: Vec<i64> = sqlx::query_scalar(
            "SELECT d.id FROM downloads d JOIN indexers i ON i.id = d.indexer_id
             WHERE d.state NOT IN ('completed', 'failed')
               AND CASE WHEN ?1 IS NULL THEN coalesce(i.upload_limit, 0) > 0 ELSE i.id = ?1 END",
        )
        .bind(indexer)
        .fetch_all(&self.db)
        .await?;
        for id in ids {
            self.recheck(id).await?;
        }
        Ok(())
    }

    /// Stops the session; the next use starts it again with the current settings.
    pub async fn restart(&self) {
        if let Some(session) = self.session.lock().await.take() {
            session.stop().await;
        }
        // With no download to resume, nothing else would clear what the new settings fixed.
        *self.error.lock().expect("engine error lock") = None;
        self.port_wake.notify_one();
    }

    /// Applies the speed limits from the settings to the running engine.
    pub async fn apply_limits(&self) -> Result<()> {
        if let Some(session) = self.session.lock().await.clone() {
            let mut limits = settings(&self.db, &self.data_dir).await?.limits();
            if self
                .scheduled_off
                .load(std::sync::atomic::Ordering::Relaxed)
            {
                // shortcut: "no transfer" throttles to 1 B/s rather than pausing seeding torrents;
                // pausing them would need their own state to come back from.
                let one = std::num::NonZeroU32::new(1);
                (limits.download_bps, limits.upload_bps) = (one, one);
            }
            session.ratelimits.set_download_bps(limits.download_bps);
            session.ratelimits.set_upload_bps(limits.upload_bps);
        }
        Ok(())
    }

    /// Keeps the torrent port forwarded on the router, moving to a free port when another device
    /// has it, and records how it went in [`Engine::port`].
    fn start_port_forwarding(self: &Arc<Self>) {
        use super::ports::{self, PortState, PortStatus};
        if self
            .ports_started
            .swap(true, std::sync::atomic::Ordering::SeqCst)
        {
            return;
        }
        let weak: Weak<Self> = Arc::downgrade(self);
        let upnp = self.options.upnp;
        tokio::spawn(async move {
            let mut moves = 0;
            loop {
                let Some(engine) = weak.upgrade() else { return };
                let Ok(settings) = settings(&engine.db, &engine.data_dir).await else {
                    return;
                };
                if !upnp {
                    *engine.port.lock().expect("port lock") =
                        PortStatus::new(settings.port, PortState::Off);
                    return;
                }
                let (status, moving, again) =
                    ports::next(settings.port, ports::forward(settings.port).await, moves);
                *engine.port.lock().expect("port lock") = status;
                if moving && let Some(port) = ports::free_port(settings.port) {
                    moves += 1;
                    tracing::info!(
                        from = settings.port,
                        to = port,
                        "torrent port taken on the router: moving"
                    );
                    let _ = crate::metadata::set_setting(
                        &engine.db,
                        SETTING_PORT,
                        Some(&port.to_string()),
                    )
                    .await;
                    engine.restart().await;
                    if let Err(e) = engine.resume().await {
                        tracing::warn!(error = format!("{e:#}"), "downloads not resumed");
                    }
                    continue;
                }
                let wake = Arc::clone(&engine.port_wake);
                drop(engine);
                tokio::select! {
                    () = tokio::time::sleep(again) => {}
                    () = wake.notified() => moves = 0,
                }
            }
        });
    }

    /// At server start: resumes the engine when downloads exist, and re-adds queued ones.
    /// Starts the engine (and its monitor) if it isn't running.
    pub async fn start(self: &Arc<Self>) -> Result<()> {
        self.session().await.map(drop)
    }

    pub async fn resume(self: &Arc<Self>) -> Result<()> {
        let rows: Vec<Row> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {ROW} FROM downloads WHERE state NOT IN ('completed', 'failed')"
        )))
        .fetch_all(&self.db)
        .await?;
        // A watch folder needs the engine's monitor running, downloads or not.
        let watching = settings(&self.db, &self.data_dir)
            .await?
            .watch_folder
            .is_some();
        if rows.is_empty() && !watching {
            return Ok(());
        }
        self.start().await?;
        for row in rows.into_iter().filter(|r| r.state == "queued") {
            let this = Arc::clone(self);
            tokio::spawn(async move {
                let stream: bool =
                    sqlx::query_scalar("SELECT purpose = 'stream' FROM downloads WHERE id = ?")
                        .bind(row.id)
                        .fetch_one(&this.db)
                        .await
                        .unwrap_or(false);
                this.hand_over(
                    row.id,
                    row.info_hash,
                    AddTorrent::from_url(row.source),
                    stream,
                )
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
        let id: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "INSERT INTO downloads (info_hash, name, source, release_title, indexer_id, size, wanted_id, season, episodes,
                library_id, purpose, item_id, added_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, {NOW}) RETURNING id"
        )))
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
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "INSERT INTO grab_history (wanted_id, info_hash, guid, title, grabbed_at) VALUES (?, ?, ?, ?, {NOW})"
            )))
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
        tokio::spawn(async move { this.hand_over(id, hash, add, stream).await });
        Ok(self
            .get(id)
            .await?
            .ok_or_else(|| anyhow!("download vanished"))?)
    }

    async fn hand_over(
        self: Arc<Self>,
        id: i64,
        hash: String,
        add: AddTorrent<'static>,
        stream: bool,
    ) {
        let result = async {
            let session = self.session().await?;
            let options = AddTorrentOptions {
                // A stream fetches nothing until a file is chosen to play.
                paused: stream,
                overwrite: true,
                initial_peers: (!self.options.initial_peers.is_empty()).then(|| self.options.initial_peers.clone()),
                preferred_id: engine_id(&hash),
                ratelimits: self.own_limits(id).await?,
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
                    // Paused by hand while its details were on their way.
                    let paused: bool = sqlx::query_scalar(
                        "SELECT EXISTS (SELECT 1 FROM downloads WHERE id = ? AND state = 'paused')",
                    )
                    .bind(id)
                    .fetch_one(&self.db)
                    .await?;
                    if paused && !stream && !handle.is_paused() {
                        session.pause(&handle).await?;
                    }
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
            self.events
                .publish("download.failed", serde_json::json!({ "id": id }));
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
                            audio: super::streaming::is_audio(&name, f.len),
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
            Some(index) => files
                .into_iter()
                .find(|f| f.index == index && (f.video || f.audio)),
            // The largest video; with none, the first track.
            None => {
                let videos = files
                    .iter()
                    .filter(|f| f.video)
                    .max_by_key(|f| f.size)
                    .cloned();
                videos.or_else(|| {
                    files
                        .into_iter()
                        .filter(|f| f.audio)
                        .min_by(|a, b| a.name.cmp(&b.name))
                })
            }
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
        let rows: Vec<Row> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {ROW},
                -- Its wanted entry's library; once that entry is done and gone, the library its files
                -- are in now (the scan's record: imported_files keeps the library planned at import),
                -- else the planned one while they aren't scanned yet.
                coalesce((SELECT l.name FROM wanted w JOIN libraries l ON l.id = coalesce(downloads.library_id, w.library_id)
                          WHERE w.id = downloads.wanted_id),
                         (SELECT l.name FROM imported_files f JOIN media_files m ON m.path = f.path
                          JOIN libraries l ON l.id = m.library_id
                          WHERE f.download_id = downloads.id ORDER BY m.id LIMIT 1),
                         (SELECT l.name FROM imported_files f JOIN libraries l ON l.id = f.library_id
                          WHERE f.download_id = downloads.id LIMIT 1)) AS library_name,
                (SELECT w.title FROM wanted w WHERE w.id = downloads.wanted_id) AS wanted_title,
                (SELECT w.poster_url FROM wanted w WHERE w.id = downloads.wanted_id) AS poster_url,
                (SELECT name FROM indexers WHERE id = downloads.indexer_id) AS indexer_name,
                (SELECT seed_ratio FROM indexers WHERE id = downloads.indexer_id) AS indexer_seed_ratio,
                (SELECT seed_minutes FROM indexers WHERE id = downloads.indexer_id) AS indexer_seed_minutes,
                coalesce((SELECT seed_both FROM indexers WHERE id = downloads.indexer_id), 1) AS indexer_seed_both,
                CAST((julianday('now') - julianday(completed_at)) * 1440 AS INTEGER) AS seeded_minutes,
                coalesce(queue_position, id) AS queue_order,
                CAST((julianday('now') - julianday(stalled_since)) * 1440 AS INTEGER) AS stalled_minutes,
                coalesce((SELECT NOT allow_streaming FROM indexers WHERE id = downloads.indexer_id), 0) AS streaming_forbidden,
                downloads.start_now, downloads.download_limit AS own_download_limit,
                downloads.upload_limit AS own_upload_limit, downloads.seed_ratio AS own_seed_ratio,
                downloads.seed_minutes AS own_seed_minutes
             FROM downloads ORDER BY id DESC"
        )))
        .fetch_all(&self.db)
        .await?;
        let settings = settings(&self.db, &self.data_dir).await?;
        // Places in line: the waiting downloads in queue order.
        let mut waiting: Vec<(i64, i64)> = rows
            .iter()
            .filter(|r| r.state == "waiting")
            .map(|r| (r.queue_order.unwrap_or(r.id), r.id))
            .collect();
        waiting.sort();
        let place = |id: i64| waiting.iter().position(|w| w.1 == id).map(|p| p as i64 + 1);
        let mut unfinished: Vec<(i64, i64)> = rows
            .iter()
            .filter(|r| r.completed_at.is_none())
            .map(|r| (r.queue_order.unwrap_or(r.id), r.id))
            .collect();
        unfinished.sort();
        let position = |id: i64| unfinished.iter().position(|w| w.1 == id).map(|p| p as i64);
        let session = self.session.lock().await.clone();
        Ok(rows
            .into_iter()
            .map(|row| {
                let handle = session.as_ref().and_then(|s| {
                    let key = TorrentIdOrHash::try_from(row.info_hash.as_str()).ok()?;
                    s.get(key)
                });
                let stats = handle.as_ref().map(|h| h.stats());
                let playable = handle.as_ref().is_some_and(|h| {
                    h.with_metadata(|m| {
                        m.file_infos.iter().any(|f| {
                            let name = f.relative_filename.to_string_lossy();
                            super::streaming::is_video(&name, f.len)
                                || super::streaming::is_audio(&name, f.len)
                        })
                    })
                    .unwrap_or(false)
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
                // While it seeds: what towards.
                let goal = (row.state == "seeding").then(|| {
                    let (rules, both) = goal_rules(
                        (row.own_seed_ratio, row.own_seed_minutes),
                        (row.indexer_seed_ratio, row.indexer_seed_minutes),
                        row.indexer_seed_both,
                    );
                    seed_goal(
                        (settings.seed_ratio, settings.seed_minutes),
                        rules,
                        both,
                        row.seeded_minutes.unwrap_or(0),
                    )
                });
                Download {
                    id: row.id,
                    info_hash: row.info_hash,
                    name: row.name,
                    release_title: row.release_title,
                    indexer_id: row.indexer_id,
                    indexer_name: row.indexer_name,
                    // Read before `state` moves: a finished download no longer needs it.
                    start_now: row.start_now && row.state != "completed",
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
                    poster_url: row.poster_url,
                    seed_goal: goal,
                    queue_place: place(row.id),
                    queue_position: position(row.id),
                    playable,
                    stalled_minutes: row.stalled_minutes.filter(|&m| m >= STALLED_MINUTES),
                    streaming_allowed: !row.streaming_forbidden,
                    files_removed: row.files_removed_at.is_some(),
                    download_limit: row.own_download_limit,
                    upload_limit: row.own_upload_limit,
                    seed_ratio: row.own_seed_ratio,
                    seed_minutes: row.own_seed_minutes,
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

    /// A download's details; `None` when there's no such download.
    pub async fn details(self: &Arc<Self>, id: i64) -> Result<Option<DownloadDetails>> {
        let row: Option<(String, String, String, Option<String>)> = sqlx::query_as(
            "SELECT info_hash, source, added_at, completed_at FROM downloads WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(&self.db)
        .await?;
        let Some((info_hash, source, added_at, completed_at)) = row else {
            return Ok(None);
        };
        let mut details = DownloadDetails {
            files: Vec::new(),
            trackers: Vec::new(),
            info_hash,
            source,
            folder: None,
            added_at,
            completed_at,
        };
        if let Some((_, handle)) = self.handle(id).await? {
            let mut trackers: Vec<String> = handle
                .shared()
                .trackers
                .iter()
                .map(|u| u.to_string())
                .collect();
            trackers.sort();
            details.trackers = trackers;
            details.folder = Some(handle.output_folder().to_string_lossy().into_owned());
            let progress = handle.stats().file_progress;
            let only = handle.only_files();
            details.files = handle
                .with_metadata(|m| {
                    m.file_infos
                        .iter()
                        .enumerate()
                        .map(|(index, f)| DownloadFile {
                            index,
                            name: f.relative_filename.to_string_lossy().into_owned(),
                            size: f.len,
                            done: progress.get(index).copied().unwrap_or(0),
                            wanted: only.as_ref().is_none_or(|o| o.contains(&index)),
                        })
                        .collect()
                })
                .unwrap_or_default();
        }
        Ok(Some(details))
    }

    /// Fetches only `files` of download `id` (at least one); the others are skipped.
    pub async fn choose_files(self: &Arc<Self>, id: i64, files: &[usize]) -> Result<(), AddError> {
        let Some((session, handle)) = self.handle(id).await? else {
            return Err(AddError::Invalid(
                "the download's files aren't known yet".into(),
            ));
        };
        let count = handle
            .with_metadata(|m| m.file_infos.len())
            .map_err(|_| AddError::Invalid("the download's files aren't known yet".into()))?;
        if files.is_empty() {
            return Err(AddError::Invalid("keep at least one file".into()));
        }
        if files.iter().any(|&f| f >= count) {
            return Err(AddError::Invalid("no such file in this download".into()));
        }
        session
            .update_only_files(&handle, &files.iter().copied().collect())
            .await?;
        Ok(())
    }

    /// Checks a download's files on disk again (refetching what's missing or damaged) and asks its
    /// trackers for peers: the engine re-adds it over the same files.
    pub async fn recheck(self: &Arc<Self>, id: i64) -> Result<bool> {
        let Some((session, handle)) = self.handle(id).await? else {
            return Ok(false);
        };
        let bytes = handle.with_metadata(|m| m.torrent_bytes.clone())?;
        let only_files = handle.only_files();
        let paused = handle.with_state(|s| matches!(s, librqbit::ManagedTorrentState::Paused(_)));
        let folder = handle.output_folder().to_string_lossy().into_owned();
        session.delete(handle.id().into(), false).await?;
        session
            .add_torrent(
                AddTorrent::from_bytes(bytes),
                Some(AddTorrentOptions {
                    paused,
                    overwrite: true,
                    only_files,
                    output_folder: Some(folder),
                    initial_peers: (!self.options.initial_peers.is_empty())
                        .then(|| self.options.initial_peers.clone()),
                    preferred_id: engine_id(&handle.info_hash().as_string()),
                    ratelimits: self.own_limits(id).await?,
                    ..Default::default()
                }),
            )
            .await?;
        Ok(true)
    }

    /// Pauses every running download (streams aside).
    pub async fn pause_all(self: &Arc<Self>) -> Result<()> {
        let ids: Vec<i64> = sqlx::query_scalar(
            "SELECT id FROM downloads WHERE state IN ('downloading', 'seeding', 'waiting') AND coalesce(purpose, '') != 'stream'",
        )
        .fetch_all(&self.db)
        .await?;
        // One the engine refuses doesn't keep the others running.
        let mut failed = None;
        for id in ids {
            if let Err(e) = self.pause(id).await {
                tracing::warn!(id, error = %e, "download not paused");
                failed = Some(e);
            }
        }
        failed.map_or(Ok(()), Err)
    }

    /// Resumes every paused download (streams aside).
    pub async fn resume_all(self: &Arc<Self>) -> Result<()> {
        let ids: Vec<i64> = sqlx::query_scalar(
            "SELECT id FROM downloads WHERE state = 'paused' AND coalesce(purpose, '') != 'stream'",
        )
        .fetch_all(&self.db)
        .await?;
        let mut failed = None;
        for id in ids {
            if let Err(e) = self.resume_download(id).await {
                tracing::warn!(id, error = %e, "download not resumed");
                failed = Some(e);
            }
        }
        failed.map_or(Ok(()), Err)
    }

    /// Removes the downloads that finished, and their files in the downloads folder: never a file
    /// a library holds (a library inside the downloads folder), which stays with its download's
    /// other files. Libraries keep their own copies. Returns how many.
    pub async fn remove_finished(self: &Arc<Self>) -> Result<usize> {
        let ids: Vec<i64> = sqlx::query_scalar(
            "SELECT id FROM downloads WHERE completed_at IS NOT NULL AND coalesce(purpose, '') != 'stream'",
        )
        .fetch_all(&self.db)
        .await?;
        let folder = settings(&self.db, &self.data_dir).await?.folder;
        let in_libraries: Vec<String> = sqlx::query_scalar(
            "SELECT path FROM media_files WHERE substr(path, 1, length(?1)) = ?1",
        )
        .bind(&folder)
        .fetch_all(&self.db)
        .await?;
        for &id in &ids {
            self.delete_files(id, &in_libraries).await?;
            self.remove(id, false).await?;
        }
        Ok(ids.len())
    }

    /// Moves a download to `position` (0 first) among the unfinished ones.
    pub async fn set_position(&self, id: i64, position: usize) -> Result<bool> {
        let mut order: Vec<i64> = sqlx::query_scalar(
            "SELECT id FROM downloads WHERE completed_at IS NULL AND coalesce(purpose, '') != 'stream'
             ORDER BY coalesce(queue_position, id), id",
        )
        .fetch_all(&self.db)
        .await?;
        let Some(at) = order.iter().position(|&d| d == id) else {
            return Ok(false);
        };
        order.remove(at);
        order.insert(position.min(order.len()), id);
        let mut tx = self.db.begin().await?;
        for (place, id) in order.iter().enumerate() {
            sqlx::query("UPDATE downloads SET queue_position = ? WHERE id = ?")
                .bind(place as i64)
                .bind(id)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(true)
    }

    /// Runs the first `max_active` unfinished downloads in queue order; the others wait (paused in
    /// the engine). A download paused by hand stays paused and takes no slot.
    async fn enforce_queue(&self, session: &Arc<Session>, slots: Option<i64>) -> Result<()> {
        let rows: Vec<(i64, String, String, bool)> = sqlx::query_as(
            "SELECT id, info_hash, state, start_now FROM downloads
             WHERE state IN ('queued', 'downloading', 'waiting') AND completed_at IS NULL
               AND coalesce(purpose, '') != 'stream'
             ORDER BY coalesce(queue_position, id), id",
        )
        .fetch_all(&self.db)
        .await?;
        // Those started now run and take no slot.
        let mut used = 0;
        for (id, hash, state, start_now) in rows {
            let run = start_now || slots.is_none_or(|n| used < n);
            if !start_now {
                used += 1;
            }
            let Some(handle) = TorrentIdOrHash::try_from(hash.as_str())
                .ok()
                .and_then(|k| session.get(k))
            else {
                // A magnet still looking for its details takes a slot: nothing to pause yet.
                continue;
            };
            // Still checking its files on disk: it can't be paused or resumed until it's done.
            if handle.with_state(|s| matches!(s, librqbit::ManagedTorrentState::Initializing(_))) {
                continue;
            }
            match (run, state.as_str()) {
                (true, "waiting") => {
                    session.unpause(&handle).await?;
                    sqlx::query("UPDATE downloads SET state = 'downloading' WHERE id = ?")
                        .bind(id)
                        .execute(&self.db)
                        .await?;
                }
                (false, "downloading" | "queued") => {
                    session.pause(&handle).await?;
                    sqlx::query("UPDATE downloads SET state = 'waiting' WHERE id = ?")
                        .bind(id)
                        .execute(&self.db)
                        .await?;
                }
                _ => {}
            }
        }
        Ok(())
    }

    /// Pauses download `id`. One waiting its turn is already paused in the engine, and one still
    /// fetching its details isn't in it yet (it's paused once added): both are only marked paused.
    pub async fn pause(self: &Arc<Self>, id: i64) -> Result<bool> {
        let exists: bool =
            sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM downloads WHERE id = ?)")
                .bind(id)
                .fetch_one(&self.db)
                .await?;
        if !exists {
            return Ok(false);
        }
        if let Some((session, handle)) = self.handle(id).await?
            && handle.with_state(|s| {
                matches!(
                    s,
                    librqbit::ManagedTorrentState::Live(_)
                        | librqbit::ManagedTorrentState::Initializing(_)
                )
            })
        {
            session.pause(&handle).await?;
        }
        sqlx::query("UPDATE downloads SET state = 'paused', start_now = 0 WHERE id = ?")
            .bind(id)
            .execute(&self.db)
            .await?;
        Ok(true)
    }

    /// Runs unfinished download `id` now, past the queue's limit. `None`: no such download;
    /// `Some(false)`: it's finished or failed.
    pub async fn start_now(self: &Arc<Self>, id: i64) -> Result<Option<bool>> {
        let row: Option<(String, Option<String>)> =
            sqlx::query_as("SELECT state, completed_at FROM downloads WHERE id = ?")
                .bind(id)
                .fetch_optional(&self.db)
                .await?;
        let Some((state, completed)) = row else {
            return Ok(None);
        };
        if completed.is_some() || state == "failed" {
            return Ok(Some(false));
        }
        sqlx::query("UPDATE downloads SET start_now = 1 WHERE id = ?")
            .bind(id)
            .execute(&self.db)
            .await?;
        self.resume_download(id).await?;
        Ok(Some(true))
    }

    /// Ends download `id`'s sharing now, as a reached goal does. `None`: no such download;
    /// `Some(false)`: it isn't sharing.
    pub async fn stop_sharing(self: &Arc<Self>, id: i64) -> Result<Option<bool>> {
        let state: Option<String> = sqlx::query_scalar("SELECT state FROM downloads WHERE id = ?")
            .bind(id)
            .fetch_optional(&self.db)
            .await?;
        match state.as_deref() {
            None => return Ok(None),
            Some("seeding") => {}
            Some(_) => return Ok(Some(false)),
        }
        if let Some((session, handle)) = self.handle(id).await?
            && handle.with_state(|s| matches!(s, librqbit::ManagedTorrentState::Live(_)))
        {
            session.pause(&handle).await?;
        }
        sqlx::query("UPDATE downloads SET state = 'completed' WHERE id = ?")
            .bind(id)
            .execute(&self.db)
            .await?;
        self.events
            .publish("download.shared", serde_json::json!({ "id": id }));
        Ok(Some(true))
    }

    /// Sets download `id`'s own caps in KB/s (none: no cap of its own); a running one is added
    /// again with them (its files are checked first). False: no such download.
    pub async fn set_limits(
        self: &Arc<Self>,
        id: i64,
        download: Option<i64>,
        upload: Option<i64>,
    ) -> Result<bool> {
        let changed = sqlx::query(
            "UPDATE downloads SET download_limit = ?1, upload_limit = ?2 WHERE id = ?3",
        )
        .bind(download.filter(|&k| k > 0))
        .bind(upload.filter(|&k| k > 0))
        .bind(id)
        .execute(&self.db)
        .await?
        .rows_affected();
        if changed == 0 {
            return Ok(false);
        }
        let state: String = sqlx::query_scalar("SELECT state FROM downloads WHERE id = ?")
            .bind(id)
            .fetch_one(&self.db)
            .await?;
        if !matches!(state.as_str(), "completed" | "failed") {
            self.recheck(id).await?;
        }
        Ok(true)
    }

    /// Sets download `id`'s own sharing goal (both none: its indexer's, else the settings').
    /// False: no such download.
    pub async fn set_sharing(
        &self,
        id: i64,
        ratio: Option<f64>,
        minutes: Option<i64>,
    ) -> Result<bool> {
        Ok(
            sqlx::query("UPDATE downloads SET seed_ratio = ?1, seed_minutes = ?2 WHERE id = ?3")
                .bind(ratio)
                .bind(minutes)
                .bind(id)
                .execute(&self.db)
                .await?
                .rows_affected()
                > 0,
        )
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

    /// Makes running download `id` announce itself to its trackers and the DHT again. `None`: no
    /// such download; `Some(false)`: it isn't running (paused, waiting, failed).
    pub async fn announce(self: &Arc<Self>, id: i64) -> Result<Option<bool>> {
        let state: Option<String> = sqlx::query_scalar("SELECT state FROM downloads WHERE id = ?")
            .bind(id)
            .fetch_optional(&self.db)
            .await?;
        let Some(state) = state else {
            return Ok(None);
        };
        if !matches!(state.as_str(), "downloading" | "seeding") {
            return Ok(Some(false));
        }
        let Some((session, handle)) = self.handle(id).await? else {
            return Ok(Some(false));
        };
        if !handle.with_state(|s| matches!(s, librqbit::ManagedTorrentState::Live(_))) {
            return Ok(Some(false));
        }
        // shortcut: librqbit 9.1 has no reannounce call; pausing and resuming restarts the
        // torrent's tracker and DHT announces. A real one needs an upstream API.
        session.pause(&handle).await?;
        session.unpause(&handle).await?;
        Ok(Some(true))
    }

    pub async fn resume_download(self: &Arc<Self>, id: i64) -> Result<bool> {
        let Some((session, handle)) = self.handle(id).await? else {
            return Ok(false);
        };
        if !handle.with_state(|s| matches!(s, librqbit::ManagedTorrentState::Live(_))) {
            session.unpause(&handle).await?;
        }
        let finished = handle.stats().finished;
        sqlx::query("UPDATE downloads SET state = ? WHERE id = ?")
            .bind(if finished { "seeding" } else { "downloading" })
            .bind(id)
            .execute(&self.db)
            .await?;
        Ok(true)
    }

    /// Deletes a finished download's files from the downloads folder, keeping it listed. Never when
    /// one of them is one of `library_files` (a downloads folder inside a library). False when it
    /// isn't in the engine.
    pub async fn delete_files(self: &Arc<Self>, id: i64, library_files: &[String]) -> Result<bool> {
        let Some((session, handle)) = self.handle(id).await? else {
            return Ok(false);
        };
        let folder = handle.output_folder().to_path_buf();
        let ours: Vec<PathBuf> = handle.with_metadata(|m| {
            m.file_infos
                .iter()
                .map(|f| folder.join(&f.relative_filename))
                .collect()
        })?;
        let same = |a: &std::path::Path, b: &std::path::Path| {
            a == b || matches!((a.canonicalize(), b.canonicalize()), (Ok(x), Ok(y)) if x == y)
        };
        if ours.iter().any(|p| {
            library_files
                .iter()
                .any(|l| same(p, std::path::Path::new(l)))
        }) {
            return Ok(false);
        }
        session.delete(handle.id().into(), true).await?;
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE downloads SET files_removed_at = {NOW} WHERE id = ?"
        )))
        .bind(id)
        .execute(&self.db)
        .await?;
        self.events
            .publish("download.progress", serde_json::json!({}));
        Ok(true)
    }

    /// Files in the downloads folder no download owns: left by downloads removed while keeping
    /// their files. A download owns its torrent's files, or, when it isn't in the engine (queued,
    /// failed), everything under its name. None while the engine isn't running.
    pub async fn leftovers(self: &Arc<Self>) -> Result<Option<Vec<(PathBuf, u64)>>> {
        let Some(session) = self.session.lock().await.clone() else {
            return Ok(None);
        };
        let settings = settings(&self.db, &self.data_dir).await?;
        let folder = PathBuf::from(&settings.folder);
        let owned: std::collections::HashSet<PathBuf> = session.with_torrents(|torrents| {
            torrents
                .flat_map(|(_, t)| {
                    let base = t.output_folder().to_path_buf();
                    t.with_metadata(|m| {
                        m.file_infos
                            .iter()
                            .map(|f| base.join(&f.relative_filename))
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_default()
                })
                .collect()
        });
        let names: std::collections::HashSet<String> =
            sqlx::query_scalar("SELECT name FROM downloads WHERE files_removed_at IS NULL")
                .fetch_all(&self.db)
                .await?
                .into_iter()
                .collect();
        // Never inside a library folder, nor one of its files: a library may sit in the downloads folder.
        let mut kept: Vec<PathBuf> = sqlx::query_scalar::<_, String>(
            "SELECT path FROM library_folders UNION SELECT path FROM imported_files",
        )
        .fetch_all(&self.db)
        .await?
        .into_iter()
        .map(PathBuf::from)
        .collect();
        kept.extend(settings.watch_folder.map(PathBuf::from));
        Ok(Some(
            tokio::task::spawn_blocking(move || {
                let mut found = Vec::new();
                let mut pending = vec![folder.clone()];
                while let Some(dir) = pending.pop() {
                    if kept.iter().any(|k| dir.starts_with(k)) {
                        continue;
                    }
                    let Ok(entries) = std::fs::read_dir(&dir) else {
                        continue;
                    };
                    for entry in entries.flatten() {
                        let path = entry.path();
                        let Ok(kind) = entry.file_type() else {
                            continue;
                        };
                        let named = path
                            .strip_prefix(&folder)
                            .ok()
                            .and_then(|p| p.components().next())
                            .is_some_and(|c| names.contains(&*c.as_os_str().to_string_lossy()));
                        // Hidden ones are Lithium's own (`.linked`, copies arriving from linked
                        // servers) or the system's. Links are never followed nor deleted.
                        let hidden = entry.file_name().to_string_lossy().starts_with('.');
                        if named || hidden || kind.is_symlink() || kept.contains(&path) {
                            continue;
                        }
                        if kind.is_dir() {
                            pending.push(path);
                        } else if kind.is_file() && !owned.contains(&path) {
                            let size = entry.metadata().map_or(0, |m| m.len());
                            found.push((path, size));
                        }
                    }
                }
                found.sort();
                found
            })
            .await?,
        ))
    }

    /// Deletes those of `paths` that are leftovers (see [`Engine::leftovers`]), then the folders
    /// they leave empty. Returns how many files and bytes.
    pub async fn delete_leftovers(self: &Arc<Self>, paths: &[PathBuf]) -> Result<(usize, u64)> {
        let Some(leftovers) = self.leftovers().await? else {
            return Ok((0, 0));
        };
        let folder = PathBuf::from(settings(&self.db, &self.data_dir).await?.folder);
        let wanted: std::collections::HashSet<&PathBuf> = paths.iter().collect();
        let doomed: Vec<(PathBuf, u64)> = leftovers
            .into_iter()
            .filter(|(p, _)| wanted.contains(p))
            .collect();
        Ok(tokio::task::spawn_blocking(move || {
            let (mut count, mut bytes) = (0, 0);
            for (path, size) in doomed {
                if std::fs::remove_file(&path).is_ok() {
                    count += 1;
                    bytes += size;
                    let mut dir = path.parent();
                    while let Some(d) = dir.filter(|d| d.starts_with(&folder) && *d != folder) {
                        // Fails, and stops, at the first folder that isn't empty.
                        if std::fs::remove_dir(d).is_err() {
                            break;
                        }
                        dir = d.parent();
                    }
                }
            }
            (count, bytes)
        })
        .await?)
    }

    /// Removes a download, and its files when asked.
    pub async fn remove(self: &Arc<Self>, id: i64, delete_files: bool) -> Result<bool> {
        let hash: Option<String> =
            sqlx::query_scalar("SELECT info_hash FROM downloads WHERE id = ?")
                .bind(id)
                .fetch_optional(&self.db)
                .await?;
        let Some(hash) = hash else { return Ok(false) };
        // A finished download is never grabbed again (a pack partly imported would loop); one
        // removed before it finished may be.
        sqlx::query(
            "UPDATE grab_history SET rejected = 1 WHERE info_hash = lower(?)
               AND EXISTS (SELECT 1 FROM downloads WHERE id = ? AND completed_at IS NOT NULL)",
        )
        .bind(&hash)
        .bind(id)
        .execute(&self.db)
        .await?;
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
            for round in 0u64.. {
                every.tick().await;
                let Some(engine) = weak.upgrade() else { return };
                if let Err(e) = engine.tick().await {
                    tracing::warn!(error = format!("{e:#}"), "download monitor failed");
                }
                if round % 15 == 0
                    && let Err(e) = engine.automate().await
                {
                    tracing::warn!(error = format!("{e:#}"), "download chores failed");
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
        if let Err(e) = self.follow_schedule(&settings).await {
            tracing::warn!(error = %e, "speed schedule not applied");
        }
        let low = self.check_disk(&settings).await;
        let off = self
            .scheduled_off
            .load(std::sync::atomic::Ordering::Relaxed);
        let slots = if low || off {
            Some(0)
        } else {
            (settings.max_active > 0).then_some(settings.max_active)
        };
        // A torrent the engine can't pause or resume yet mustn't stop the rest of the check.
        if let Err(e) = self.enforce_queue(&session, slots).await {
            tracing::warn!(error = %e, "download queue not applied");
        }
        let rows: Vec<Row> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {ROW} FROM downloads WHERE state IN ('downloading', 'seeding')"
        )))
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
                self.events
                    .publish("download.failed", serde_json::json!({ "id": row.id }));
                continue;
            }
            active = true;
            // No peer while unfinished: stalled since then (cleared by the first peer).
            if !stats.finished {
                let peers = stats
                    .live
                    .as_ref()
                    .map_or(0, |l| l.snapshot.peer_stats.live);
                let mark = format!(
                    "UPDATE downloads SET stalled_since = {NOW} WHERE id = ? AND stalled_since IS NULL"
                );
                let clear = "UPDATE downloads SET stalled_since = NULL WHERE id = ? AND stalled_since IS NOT NULL";
                sqlx::query(sqlx::AssertSqlSafe(if peers == 0 {
                    mark.as_str()
                } else {
                    clear
                }))
                .bind(row.id)
                .execute(&self.db)
                .await?;
            }
            if !stats.finished {
                continue;
            }
            if row.completed_at.is_none() {
                sqlx::query(sqlx::AssertSqlSafe(format!(
                    "UPDATE downloads SET state = 'seeding', completed_at = {NOW} WHERE id = ?"
                )))
                .bind(row.id)
                .execute(&self.db)
                .await?;
                self.events.publish(
                    "download.completed",
                    serde_json::json!({ "id": row.id, "info_hash": row.info_hash }),
                );
                continue;
            }
            if row.state == "downloading" {
                // Finished again after a recheck: it seeds.
                sqlx::query("UPDATE downloads SET state = 'seeding' WHERE id = ?")
                    .bind(row.id)
                    .execute(&self.db)
                    .await?;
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
            let rules: Option<(Option<f64>, Option<i64>, bool)> = match row.indexer_id {
                Some(id) => {
                    sqlx::query_as(
                        "SELECT seed_ratio, seed_minutes, seed_both FROM indexers WHERE id = ?",
                    )
                    .bind(id)
                    .fetch_optional(&self.db)
                    .await?
                }
                None => None,
            };
            let (indexer_ratio, indexer_minutes, indexer_both) =
                rules.unwrap_or((None, None, true));
            let own: (Option<f64>, Option<i64>) =
                sqlx::query_as("SELECT seed_ratio, seed_minutes FROM downloads WHERE id = ?")
                    .bind(row.id)
                    .fetch_one(&self.db)
                    .await?;
            let (rules, both) = goal_rules(own, (indexer_ratio, indexer_minutes), indexer_both);
            let global = (settings.seed_ratio, settings.seed_minutes);
            if seeding_done(ratio, seeded_minutes, global, rules, both) {
                session.pause(&handle).await?;
                sqlx::query("UPDATE downloads SET state = 'completed' WHERE id = ?")
                    .bind(row.id)
                    .execute(&self.db)
                    .await?;
                // Its copy in the downloads folder can go once the library has the files.
                self.events
                    .publish("download.shared", serde_json::json!({ "id": row.id }));
            }
        }
        self.note_stalls().await?;
        if active {
            self.events
                .publish("download.progress", serde_json::json!({}));
        }
        Ok(())
    }

    /// A magnet still looking for its details counts as stalled too; a download that isn't trying
    /// (paused, waiting, done) isn't. Each download stalled for [`STALLED_MINUTES`] is announced
    /// once (`download.stalled`).
    async fn note_stalls(&self) -> Result<()> {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE downloads SET stalled_since = coalesce(stalled_since, {NOW}) WHERE state = 'queued'"
        )))
        .execute(&self.db)
        .await?;
        sqlx::query(
            "UPDATE downloads SET stalled_since = NULL
             WHERE state NOT IN ('queued', 'downloading') AND stalled_since IS NOT NULL",
        )
        .execute(&self.db)
        .await?;
        let stalled: Vec<i64> = sqlx::query_scalar(
            "SELECT id FROM downloads WHERE coalesce(purpose, '') != 'stream'
               AND (julianday('now') - julianday(stalled_since)) * 1440 >= ?",
        )
        .bind(STALLED_MINUTES)
        .fetch_all(&self.db)
        .await?;
        let mut announced = self.stalled_announced.lock().expect("stalled lock");
        announced.retain(|id| stalled.contains(id));
        for id in stalled {
            if announced.insert(id) {
                self.events
                    .publish("download.stalled", serde_json::json!({ "id": id }));
            }
        }
        Ok(())
    }
}

impl Engine {
    /// Follows the schedule: an hour turning "limited" turns "Limit speed" on, one turning "full
    /// speed" turns it off (in between, the switch is left as the admin set it); "no transfer"
    /// holds everything while it lasts.
    async fn follow_schedule(&self, settings: &DownloadSettings) -> Result<()> {
        use std::sync::atomic::Ordering;
        let mode = settings
            .limit_schedule
            .then(|| schedule_mode(&settings.speed_schedule, week_hour()));
        let off = mode == Some(b'O');
        if self.scheduled_off.swap(off, Ordering::Relaxed) != off {
            self.apply_limits().await?;
            self.events
                .publish("download.progress", serde_json::json!({}));
        }
        let changed = {
            let mut last = self.schedule_mode.lock().expect("schedule lock");
            std::mem::replace(&mut *last, mode) != mode
        };
        let limited = match mode {
            Some(b'L') => true,
            Some(b'F') => false,
            _ => return Ok(()),
        };
        if changed && settings.speed_limited != limited {
            crate::metadata::set_setting(
                &self.db,
                SETTING_SPEED_LIMITED,
                Some(&limited.to_string()),
            )
            .await?;
            self.apply_limits().await?;
            self.events
                .publish("download.progress", serde_json::json!({}));
        }
        Ok(())
    }

    /// Whether the downloads folder is under its minimum free space (1 GB more to leave that state,
    /// so downloads don't flap at the threshold). Records it in [`Engine::low_disk`].
    async fn check_disk(&self, settings: &DownloadSettings) -> bool {
        use std::sync::atomic::Ordering;
        const GB: u64 = 1 << 30;
        let was_low = self.low_disk.load(Ordering::Relaxed);
        let low = if settings.min_free_gb > 0 {
            let folder = settings.folder.clone();
            match tokio::task::spawn_blocking(move || fs4::statvfs(folder)).await {
                Ok(Ok(stats)) => {
                    let need = settings.min_free_gb as u64 * GB + if was_low { GB } else { 0 };
                    stats.available_space() < need
                }
                // A folder that can't be read (not created yet) doesn't hold downloads back.
                _ => false,
            }
        } else {
            false
        };
        if low != was_low {
            self.low_disk.store(low, Ordering::Relaxed);
            self.events
                .publish("download.progress", serde_json::json!({}));
        }
        low
    }

    /// The slower chores: adds the watch folder's .torrent files, and removes downloads that are
    /// done (when asked to). Run every 30 s by the monitor.
    pub async fn automate(self: &Arc<Self>) -> Result<()> {
        let _turn = self.automating.lock().await;
        let settings = settings(&self.db, &self.data_dir).await?;
        // Each indexer may decide for its own downloads; the others follow the Downloads settings.
        // Only once their copy in the downloads folder is gone, so none is left there unlisted.
        let done: Vec<i64> = sqlx::query_scalar(
            "SELECT d.id FROM downloads d LEFT JOIN indexers i ON i.id = d.indexer_id
             WHERE d.state = 'completed' AND d.imported_at IS NOT NULL AND d.files_removed_at IS NOT NULL
               AND coalesce(d.purpose, '') != 'stream' AND coalesce(i.remove_when_done, ?)",
        )
        .bind(settings.remove_when_done)
        .fetch_all(&self.db)
        .await?;
        for &id in &done {
            self.remove(id, false).await?;
        }
        if !done.is_empty() {
            self.events
                .publish("download.progress", serde_json::json!({}));
        }
        if let Some(folder) = settings.watch_folder {
            self.watch(std::path::Path::new(&folder)).await?;
        }
        Ok(())
    }

    /// Adds every `*.torrent` file in `folder`, renaming it `.added`, or `.invalid` when it isn't
    /// a torrent. A file that couldn't be added for another reason (the engine is down) stays for
    /// the next scan.
    async fn watch(self: &Arc<Self>, folder: &std::path::Path) -> Result<()> {
        let Ok(mut entries) = tokio::fs::read_dir(folder).await else {
            return Ok(());
        };
        while let Some(entry) = entries.next_entry().await? {
            let path = entry.path();
            let is_torrent = path
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("torrent"));
            if !is_torrent || !entry.file_type().await?.is_file() {
                continue;
            }
            // Same cap as an upload: a huge file isn't a torrent.
            // Gone meanwhile (moved by the user): nothing to add.
            let Ok(meta) = entry.metadata().await else {
                continue;
            };
            let bytes = if meta.len() > 10 * 1024 * 1024 {
                None
            } else {
                let Ok(bytes) = tokio::fs::read(&path).await else {
                    continue;
                };
                Some(bytes)
            };
            let outcome = match bytes.as_deref().map(magnet_of) {
                Some(Ok(source)) => {
                    let new = NewDownload {
                        source,
                        torrent: bytes.map(axum::body::Bytes::from),
                        release_title: None,
                        indexer_id: None,
                        size: None,
                        guid: None,
                        target: None,
                        stream_for: None,
                    };
                    match self.add(new).await {
                        Ok(_) | Err(AddError::Duplicate) => "added",
                        Err(AddError::Invalid(why)) => {
                            tracing::warn!(file = %path.display(), why, "watch folder: not a torrent");
                            "invalid"
                        }
                        Err(AddError::Other(e)) => {
                            tracing::warn!(file = %path.display(), error = format!("{e:#}"), "watch folder: not added yet");
                            continue;
                        }
                    }
                }
                _ => {
                    tracing::warn!(file = %path.display(), "watch folder: not a torrent");
                    "invalid"
                }
            };
            let mut renamed = path.clone().into_os_string();
            renamed.push(format!(".{outcome}"));
            tokio::fs::rename(&path, renamed).await?;
        }
        Ok(())
    }
}

/// Whether a finished download may stop seeding. Globally, reaching either limit is enough (0 is no
/// limit). An indexer with its own rules (private trackers) needs every non-zero limit met; its
/// missing values come from the global settings. An indexer set to "either" stops at its first
/// limit met, like the global settings. With no limit at all, it seeds on.
pub fn seeding_done(
    ratio: f64,
    minutes: i64,
    (global_ratio, global_minutes): (f64, i64),
    indexer: (Option<f64>, Option<i64>),
    indexer_both: bool,
) -> bool {
    let need_ratio = indexer.0.unwrap_or(global_ratio);
    let need_minutes = indexer.1.unwrap_or(global_minutes);
    if indexer == (None, None) || !indexer_both {
        return (need_ratio > 0.0 && ratio >= need_ratio)
            || (need_minutes > 0 && minutes >= need_minutes);
    }
    (need_ratio > 0.0 || need_minutes > 0) && ratio >= need_ratio && minutes >= need_minutes
}

/// The upload cap that applies: the lower of a download's own and its indexer's (none or 0: no cap).
pub fn lower_cap(own: Option<i64>, indexer: Option<i64>) -> Option<i64> {
    [own, indexer]
        .into_iter()
        .flatten()
        .filter(|&k| k > 0)
        .min()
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
    use super::{
        goal_rules, lower_cap, schedule_change, schedule_mode, seeding_done, valid_schedule,
    };

    #[test]
    fn a_downloads_own_goal_comes_before_its_indexers() {
        let indexer = (Some(2.0), Some(600));
        assert_eq!(goal_rules((None, None), indexer, true), (indexer, true));
        assert_eq!(
            goal_rules((Some(1.0), None), indexer, true),
            ((Some(1.0), None), false)
        );
        // Own ratio 1 is reached at 1.2, though the indexer wanted 2 and 600 minutes.
        let (rules, both) = goal_rules((Some(1.0), None), indexer, true);
        assert!(seeding_done(1.2, 5, (0.0, 0), rules, both));
        assert!(!seeding_done(1.2, 5, (0.0, 0), indexer, true));
    }

    #[test]
    fn the_lower_upload_cap_applies() {
        assert_eq!(lower_cap(Some(500), Some(200)), Some(200));
        assert_eq!(lower_cap(Some(100), None), Some(100));
        assert_eq!(lower_cap(None, Some(0)), None);
        assert_eq!(lower_cap(Some(0), Some(300)), Some(300));
    }

    #[test]
    fn weekly_schedule() {
        // Limited every day 08:00 to 23:00, no transfer on Sunday morning.
        let mut week: Vec<u8> = (0..168)
            .map(|h| {
                if (8..23).contains(&(h % 24)) {
                    b'L'
                } else {
                    b'F'
                }
            })
            .collect();
        week[6 * 24 + 9] = b'O';
        let week = String::from_utf8(week).unwrap();
        assert!(valid_schedule(&week));
        assert!(!valid_schedule("F"));
        assert!(!valid_schedule(&"X".repeat(168)));
        assert_eq!(schedule_mode(&week, 8), b'L');
        assert_eq!(schedule_mode(&week, 23), b'F');
        // Monday 10:00 is limited until 23:00.
        assert_eq!(schedule_change(&week, 10), Some(23));
        // Sunday 08:00 is limited until 09:00 (no transfer), then again from 10:00.
        assert_eq!(schedule_change(&week, 6 * 24 + 8), Some(6 * 24 + 9));
        assert_eq!(schedule_change(&week, 6 * 24 + 9), Some(6 * 24 + 10));
        // Sunday 23:00 wraps to Monday 08:00.
        assert_eq!(schedule_change(&week, 6 * 24 + 23), Some(8));
        assert_eq!(schedule_change(&"F".repeat(168), 5), None);
    }

    #[test]
    fn seeding_rules() {
        let global = (1.0, 0);
        // Globally, either limit is enough; 0 is no limit.
        assert!(seeding_done(1.0, 5, global, (None, None), true));
        assert!(!seeding_done(0.5, 9999, global, (None, None), true));
        assert!(!seeding_done(50.0, 9999, (0.0, 0), (None, None), true));
        assert!(seeding_done(0.1, 60, (2.0, 60), (None, None), true));
        // A private tracker asking for ratio 1 and 72 h: both are needed.
        let private = (Some(1.0), Some(72 * 60));
        assert!(!seeding_done(2.0, 60, global, private, true));
        assert!(!seeding_done(0.5, 80 * 60, global, private, true));
        assert!(seeding_done(1.0, 72 * 60, global, private, true));
        // Only a time is set: the global ratio still has to be met too.
        assert!(!seeding_done(
            0.2,
            72 * 60,
            global,
            (None, Some(72 * 60)),
            true
        ));
        assert!(seeding_done(
            1.0,
            72 * 60,
            global,
            (None, Some(72 * 60)),
            true
        ));
        // Nothing required anywhere: seed on.
        assert!(!seeding_done(9.0, 9999, (0.0, 0), (Some(0.0), None), true));
        // A tracker set to either: its first limit met is enough.
        let either = (Some(1.0), Some(24 * 60));
        assert!(seeding_done(1.0, 60, global, either, false));
        assert!(seeding_done(0.1, 24 * 60, global, either, false));
        assert!(!seeding_done(0.5, 60, global, either, false));
        // Always (0 and 0) seeds on either way; Until shared once stops at ratio 1 either way.
        assert!(!seeding_done(
            9.0,
            9999,
            global,
            (Some(0.0), Some(0)),
            false
        ));
        assert!(!seeding_done(9.0, 9999, global, (Some(0.0), Some(0)), true));
        assert!(seeding_done(1.0, 1, global, (Some(1.0), Some(0)), true));
        assert!(seeding_done(1.0, 1, global, (Some(1.0), Some(0)), false));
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
