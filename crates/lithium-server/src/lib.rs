//! lithium-server: media library, acquisition and streaming server.

pub mod acquire;
pub mod ai;
pub mod analysis;
pub mod api;
pub mod audit;
pub mod auth;
pub mod backup;
pub mod config;
pub mod connections;
pub mod db;
pub mod discovery;
pub mod dlna;
pub mod error;
pub mod events;
pub mod identity;
mod jellyfin;
pub mod jobs;
pub mod library;
pub mod linked;
pub mod local_ai;
pub mod logbuffer;
pub mod logfiles;
pub mod loudness;
pub mod markers;
pub mod mcp;
pub mod media;
pub mod metadata;
mod music_api;
pub mod notify;
pub mod oauth;
pub mod optimized;
pub mod parental;
pub mod playback;
pub mod public_name;
pub mod radio;
pub mod remote;
pub mod scrobble;
pub mod share;
pub mod sonic;
mod subsonic;
pub mod subtitles;
pub mod sync;
pub mod together;
pub mod tools;
pub mod tracking;
pub mod trailers;
mod ui;
pub mod usage;
pub mod zip;

use std::future::Future;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context, Result};
use axum::Router;
use sqlx::SqlitePool;
use tokio::net::TcpListener;
use tower_http::request_id::{MakeRequestUuid, PropagateRequestIdLayer, SetRequestIdLayer};
use tower_http::trace::{DefaultOnResponse, TraceLayer};
use tracing::{Level, info, warn};
use tracing_subscriber::EnvFilter;
use tracing_subscriber::Layer as _;
use tracing_subscriber::layer::SubscriberExt as _;
use tracing_subscriber::util::SubscriberInitExt as _;

use crate::config::{Config, LogFormat};

/// Server version, from Cargo metadata.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/// How long in-flight requests may take to finish after a shutdown signal.
const SHUTDOWN_DRAIN: Duration = Duration::from_secs(10);

/// Shared state available to every request handler.
#[derive(Clone)]
pub struct AppState {
    pub db: SqlitePool,
    pub identity: Arc<db::Identity>,
    pub events: events::EventBus,
    pub throttle: auth::LoginThrottle,
    pub scanner: Arc<library::scan::Scanner>,
    pub metadata: Arc<metadata::Agent>,
    /// What runs in the background, for the Jobs page.
    pub jobs: Arc<jobs::Jobs>,
    /// ffprobe program used for media information.
    pub ffprobe: std::path::PathBuf,
    /// Playback sessions (FFmpeg direct stream and transcode).
    pub transcoder: Arc<playback::session::Transcoder>,
    /// DNS TXT lookups for public names.
    pub dns: Arc<dyn public_name::TxtLookup>,
    /// The embedded torrent engine.
    pub torrents: Arc<acquire::torrents::Engine>,
    /// Searches for wanted movies and shows.
    pub monitor: Arc<acquire::monitor::Monitor>,
    /// Background media analysis (media info).
    pub analysis: Arc<analysis::Analysis>,
    /// Wakes the loudness job (volume leveling).
    pub loudness: Arc<tokio::sync::Notify>,
    /// Wakes the intro and credits detection.
    pub markers: Arc<tokio::sync::Notify>,
    pub optimized: Arc<optimized::Worker>,
    pub together: Arc<together::Together>,
    /// Sonic analysis: its job, model and index.
    pub sonic: Arc<sonic::Sonic>,
    /// The iroh endpoint (remote access).
    pub remote: Arc<remote::Remote>,
    /// How the endpoint reaches the network (tests stay on loopback).
    pub remote_network: remote::Network,
    /// Network shares and the file operations on any library path, local or on a share.
    pub shares: Arc<share::Shares>,
    /// How often the server searches each indexer on its own.
    pub budgets: Arc<acquire::budget::Budgets>,
    /// Fills streaming libraries from the provider lists.
    pub catalog: Arc<acquire::catalog::Catalog>,
    /// Checks streaming libraries' titles for a playable release.
    pub availability: Arc<acquire::availability::Checker>,
    /// Screens that accept casting now (see `api::cast`).
    pub receivers: Arc<api::cast::Receivers>,
    /// The apps open now, for agents (see `api::apps`).
    pub apps: Arc<api::apps::Apps>,
    /// DLNA renderers on the network (found when discovery is on).
    pub dlna: Arc<dlna::Dlna>,
    /// Media download links given recently (see `api::media_downloads`).
    pub media_downloads: Arc<api::media_downloads::Links>,
    /// Copies of files made for devices keeping them offline (see `api::offline`).
    pub offline_copies: Arc<playback::offline::Copies>,
    /// Syncs from Plex and the *arr apps (see `connections`).
    pub connections: Arc<connections::Syncer>,
    /// Where notifications are delivered (see `notify`).
    pub notify: Arc<notify::Notifier>,
    /// The server's linked WhatsApp number (see `notify::whatsapp`).
    pub whatsapp: Arc<notify::whatsapp::WhatsApp>,
    pub data_dir: std::path::PathBuf,
    /// How the server was started (defaults for `data_dir` in tests).
    pub config: Arc<config::Config>,
    /// Stops the server gracefully when notified (see `api::manager`).
    pub shutdown: Arc<tokio::sync::Notify>,
    /// Set with `shutdown` when the server must start again (a restore finishes at start).
    pub restart: Arc<std::sync::atomic::AtomicBool>,
}

/// How the server ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Exit {
    Stopped,
    /// It asked to be started again: exit code [`RESTART_CODE`].
    Restart,
}

/// The exit code that asks whoever runs the server to start it again (`EX_TEMPFAIL`).
pub const RESTART_CODE: u8 = 75;

impl AppState {
    /// Creates the data directory if needed, opens the database and loads the identity.
    pub async fn open(data_dir: &Path) -> Result<Self> {
        Self::open_with(data_dir, metadata::ProviderUrls::default()).await
    }

    /// Like [`AppState::open`], with custom metadata provider URLs (tests).
    pub async fn open_with(data_dir: &Path, providers: metadata::ProviderUrls) -> Result<Self> {
        std::fs::create_dir_all(data_dir)
            .with_context(|| format!("cannot create data directory {}", data_dir.display()))?;
        let db = db::open(data_dir).await?;
        let identity = Arc::new(db::identity(&db, data_dir).await?);
        let events = events::EventBus::default();
        let shares = share::Shares::new(db.clone(), data_dir, events.clone());
        share::loopback::start(Arc::clone(&shares))
            .await
            .context("cannot listen on the loopback address for network shares")?;
        let jobs = Arc::new(jobs::Jobs::new(events.clone()));
        jobs.load_switches(&db).await?;
        let local_ai = Arc::new(local_ai::Runner::new(data_dir, &providers.hugging_face));
        let metadata = metadata::Agent::new(
            db.clone(),
            events.clone(),
            Arc::clone(&jobs),
            providers,
            data_dir.join("images"),
            Arc::clone(&shares),
            local_ai,
        )?;
        let whatsapp = notify::whatsapp::WhatsApp::new(data_dir, events.clone());
        Ok(Self {
            scanner: library::scan::Scanner::new(
                db.clone(),
                events.clone(),
                Arc::clone(&metadata),
                Arc::clone(&shares),
            ),
            monitor: Arc::default(),
            analysis: Arc::default(),
            loudness: Arc::default(),
            markers: Arc::default(),
            optimized: Arc::default(),
            together: Arc::default(),
            sonic: Arc::default(),
            remote: Arc::default(),
            remote_network: remote::Network::default(),
            torrents: acquire::torrents::Engine::new(
                db.clone(),
                events.clone(),
                data_dir.to_path_buf(),
                acquire::torrents::EngineOptions::default(),
            ),
            metadata,
            jobs: Arc::clone(&jobs),
            ffprobe: "ffprobe".into(),
            transcoder: playback::session::Transcoder::new(
                "ffmpeg".into(),
                data_dir.join("transcode"),
                config::HardwareAcceleration::Auto,
                4,
                std::time::Duration::from_secs(60),
            ),
            db,
            identity,
            events,
            throttle: auth::LoginThrottle::default(),
            dns: Arc::new(public_name::SystemDns),
            shares,
            budgets: Arc::default(),
            catalog: Arc::default(),
            availability: Arc::default(),
            receivers: Arc::default(),
            apps: Arc::default(),
            dlna: Arc::new(dlna::Dlna::from_env()),
            media_downloads: Arc::default(),
            offline_copies: playback::offline::Copies::new(
                data_dir.join("offline-cache"),
                Some(Arc::clone(&jobs)),
            ),
            connections: Arc::default(),
            notify: Arc::default(),
            whatsapp,
            data_dir: data_dir.to_path_buf(),
            config: Arc::new(config::Config::load(config::Cli {
                data_dir: Some(data_dir.to_path_buf()),
                ..config::Cli::default()
            })?),
            shutdown: Arc::default(),
            restart: Arc::default(),
        })
    }
}

/// `lithium-server name [NEW]`: the server's name, after renaming it to `new` when given. Works
/// next to a running server (SQLite WAL); a new data folder gets its identity first.
pub async fn server_name(config: &Config, new: Option<&str>) -> Result<String> {
    let new = new
        .map(|name| db::clean_name(name).context("the name must be 1 to 100 characters"))
        .transpose()?;
    let data_dir = &config.data_dir;
    std::fs::create_dir_all(data_dir)
        .with_context(|| format!("cannot create data directory {}", data_dir.display()))?;
    let pool = db::open(data_dir).await?;
    let mut name = db::identity(&pool, data_dir).await?.name;
    if let Some(new) = new {
        db::set_name(&pool, new).await?;
        name = new.to_owned();
        // shortcut: same as a rename in the web settings; the advertisement needs a restart.
        if std::net::TcpStream::connect(("127.0.0.1", config.port)).is_ok() {
            eprintln!("A running server announces the new name on the network once it restarts.");
        }
    }
    pool.close().await;
    Ok(name)
}

/// Installs the global log subscriber: stdout (pretty or JSON lines), the in-memory buffers
/// of recent warnings and errors that diagnostics read, and of recent lines the Logs page reads,
/// and the day files in `<data_dir>/logs` (kept `logfiles::KEPT_DAYS` days).
pub fn init_logging(config: &Config) -> Result<()> {
    let filter = EnvFilter::try_new(&config.log)
        .with_context(|| format!("invalid log filter {:?}", config.log))?;
    let stdout = match config.log_format {
        LogFormat::Pretty => tracing_subscriber::fmt::layer().boxed(),
        LogFormat::Json => tracing_subscriber::fmt::layer().json().boxed(),
    };
    tracing_subscriber::registry()
        .with(filter)
        .with(stdout)
        .with(logbuffer::BufferLayer::new(&[
            logbuffer::global(),
            logbuffer::recent(),
        ]))
        .try_init()
        .map_err(|e| anyhow::anyhow!("cannot install logger: {e}"))?;
    let dir = config.data_dir.join("logs");
    if let Err(e) = logfiles::start(dir.clone()) {
        tracing::warn!(dir = %dir.display(), error = %e, "log files are off: the folder can't be written");
    }
    Ok(())
}

/// Builds the HTTP application: the API, then the web UI (if any) for every other path.
pub fn build_router(state: AppState, ui_dir: Option<&Path>) -> Router {
    ui::mount(api::router(state.clone()).with_state(state), ui_dir)
        .layer(cors())
        // Every response says its request id, and that request's log lines carry it.
        .layer(PropagateRequestIdLayer::x_request_id())
        .layer(
            TraceLayer::new_for_http()
                .make_span_with(|request: &axum::http::Request<axum::body::Body>| {
                    let id = request
                        .headers()
                        .get("x-request-id")
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or_default();
                    // Subsonic calls carry the app password (or a token for it) in the query, and
                    // Jellyfin calls can carry their token there (`api_key`).
                    let uri = request.uri();
                    let uri = if uri.path().starts_with("/rest/") || jellyfin::is_jellyfin_path(uri.path()) {
                        uri.path().to_owned()
                    } else {
                        uri.to_string()
                    };
                    tracing::info_span!("request", method = %request.method(), uri = %uri, request_id = %id)
                })
                .on_response(DefaultOnResponse::new().level(Level::INFO)),
        )
        .layer(SetRequestIdLayer::x_request_id(MakeRequestUuid))
}

/// Apps on other origins (the desktop app, web builds) call the API with bearer tokens.
/// Credentials are never allowed cross-origin, so cookie sessions can't be used from another site.
fn cors() -> tower_http::cors::CorsLayer {
    use axum::http::{Method, header};
    tower_http::cors::CorsLayer::new()
        .allow_origin(tower_http::cors::Any)
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
        ])
        .allow_headers([
            header::AUTHORIZATION,
            header::CONTENT_TYPE,
            header::RANGE,
            // Jellyfin apps on the web (Feishin) send their token in these.
            header::HeaderName::from_static("x-emby-authorization"),
            header::HeaderName::from_static("x-emby-token"),
            header::HeaderName::from_static("x-mediabrowser-token"),
        ])
        .expose_headers([
            header::CONTENT_RANGE,
            header::ACCEPT_RANGES,
            header::CONTENT_LENGTH,
            header::HeaderName::from_static("x-request-id"),
            header::HeaderName::from_static(api::stream::PARTIAL),
        ])
        .max_age(Duration::from_secs(3600))
}

/// Runs the server until SIGINT/SIGTERM, or until it asks for a restart.
pub async fn run(config: Config) -> Result<Exit> {
    run_until(config, shutdown_signal()).await
}

/// Runs the server until `shutdown` resolves, then drains in-flight requests.
pub async fn run_until(
    config: Config,
    shutdown: impl Future<Output = ()> + Send + 'static,
) -> Result<Exit> {
    // On the heap: its state is too large for a 2 MB thread stack in debug builds (the tests').
    Box::pin(serve(config, shutdown)).await
}

async fn serve(
    config: Config,
    shutdown: impl Future<Output = ()> + Send + 'static,
) -> Result<Exit> {
    // A restore applied before the last stop replaces the data now, while nothing has it open.
    if let Err(e) = backup::restore::finish(&config.data_dir) {
        tracing::error!(error = format!("{e:#}"), "restore not finished");
    }
    // Seek previews are no more: their folder goes, in the background (it can be large).
    let data_dir = config.data_dir.clone();
    tokio::task::spawn_blocking(move || analysis::remove_old_previews(&data_dir));
    // FFmpeg comes with Lithium: downloaded now when it's nowhere to be found.
    let (ffmpeg, ffprobe) = tools::ensure(
        config.ffmpeg.clone(),
        config.ffprobe.clone(),
        &config.data_dir,
    )
    .await;
    tracing::info!(ffmpeg = %ffmpeg.display(), ffprobe = %ffprobe.display(), "FFmpeg");
    let mut state = AppState::open(&config.data_dir).await?;
    state.ffprobe = ffprobe;
    state.config = Arc::new(config.clone());
    state.transcoder = playback::session::Transcoder::new(
        ffmpeg,
        config.data_dir.join("transcode"),
        config.hardware_acceleration,
        config.max_transcodes,
        Duration::from_secs(60),
    );
    state.transcoder.spawn_reaper();
    connections::spawn(state.clone());
    // Offline copies unused for a week go; checked hourly.
    let copies = Arc::clone(&state.offline_copies);
    tokio::spawn(async move {
        let mut hourly = tokio::time::interval(std::time::Duration::from_secs(60 * 60));
        loop {
            hourly.tick().await;
            copies.reap();
        }
    });
    public_name::spawn_rechecks(
        state.db.clone(),
        Arc::clone(&state.dns),
        state.identity.public_key.clone(),
    );
    let transcoder = Arc::clone(&state.transcoder);
    // Detect encoders in the background so the first playback doesn't wait for it.
    tokio::spawn(async move {
        transcoder.encoders().await;
    });
    // Resume metadata work left pending by the previous run.
    state.metadata.request();
    state.metadata.spawn_omdb_wake();
    if let Err(e) = acquire::budget::restore(&state).await {
        tracing::warn!(error = format!("{e:#}"), "indexers' rests not restored");
    }
    acquire::monitor::spawn(state.clone());
    acquire::catalog::spawn(state.clone());
    acquire::cardigann::source::spawn(state.clone());
    acquire::availability::spawn(state.clone());
    acquire::stream_cache::spawn(state.clone());
    api::shares::check_all(state.clone());
    jobs::follow(state.clone());
    analysis::spawn(state.clone());
    linked::spawn(state.clone());
    loudness::spawn(state.clone());
    markers::spawn(state.clone());
    library::pictures::spawn(state.clone());
    library::genres::spawn(state.clone());
    notify::sources::spawn(state.clone());
    scrobble::spawn(state.clone());
    tracking::spawn(state.clone());
    optimized::spawn(state.clone());
    sonic::spawn(state.clone());
    state.whatsapp.start();
    backup::schedule::spawn(state.clone());
    usage::spawn(state.clone());
    // Work that may touch slow folders or shares runs once the server answers.
    let background = state.clone();
    tokio::spawn(async move {
        let timed = std::time::Instant::now();
        if let Err(e) = background.scanner.start().await {
            warn!(error = format!("{e:#}"), "library scanner not started");
        }
        info!(
            elapsed_ms = timed.elapsed().as_millis() as u64,
            "library watchers ready"
        );
        let timed = std::time::Instant::now();
        if let Err(e) = library::organize::resume(&background).await {
            warn!(error = format!("{e:#}"), "organizing not resumed");
        }
        info!(
            elapsed_ms = timed.elapsed().as_millis() as u64,
            "organizing resumed"
        );
        match api::sweep_subtitle_cache(&background).await {
            Ok(0) => {}
            Ok(removed) => info!(removed, "stale cached subtitles removed"),
            Err(e) => warn!(error = format!("{e:#}"), "cached subtitles not swept"),
        }
        let timed = std::time::Instant::now();
        if let Err(e) = background.torrents.resume().await {
            warn!(error = format!("{e:#}"), "downloads not resumed");
        }
        info!(
            elapsed_ms = timed.elapsed().as_millis() as u64,
            "downloads resumed"
        );
    });
    let expired = auth::remove_expired_sessions(&state.db)
        .await
        .map_err(|e| anyhow::anyhow!("{e}"))?;
    if expired > 0 {
        info!(sessions = expired, "expired idle sessions removed");
    }

    let addr = (config.host, config.port);
    let listener = TcpListener::bind(addr)
        .await
        .with_context(|| format!("cannot listen on {}:{}", config.host, config.port))?;
    info!(
        address = %listener.local_addr()?,
        version = VERSION,
        server_id = %state.identity.server_id,
        server_name = %state.identity.name,
        public_key = %state.identity.public_key,
        "lithium-server listening"
    );

    state.dlna.spawn_fixed();
    if config.discovery {
        // TVs and other DLNA renderers, for "Play on…".
        state.dlna.spawn();
    }
    let advertisement = if config.discovery {
        let port = listener.local_addr()?.port();
        match discovery::advertise(&state.identity, port) {
            Ok(advertisement) => {
                info!(
                    service = discovery::SERVICE_TYPE,
                    "advertising on the local network"
                );
                Some(advertisement)
            }
            Err(e) => {
                warn!(error = format!("{e:#}"), "LAN discovery unavailable");
                None
            }
        }
    } else {
        None
    };

    let (drain_tx, drain_rx) = tokio::sync::oneshot::channel();
    let app = build_router(state.clone(), config.ui_dir.as_deref());
    state.remote.set_app(app.clone());
    if remote::enabled(&state.db).await? {
        let network = remote::network(&state.db, &state.remote_network).await?;
        state.remote.start(&state.data_dir, network).await;
    }
    let events = state.events.clone();
    let asked = Arc::clone(&state.shutdown);
    if state.config.manager_secret.is_some() {
        stop_with_parent(Arc::clone(&state.shutdown));
    }
    let app = app.into_make_service_with_connect_info::<std::net::SocketAddr>();
    let server = axum::serve(listener, app).with_graceful_shutdown(async move {
        tokio::select! {
            () = shutdown => {}
            () = asked.notified() => {}
        }
        info!("shutting down");
        events.shutdown();
        let _ = drain_tx.send(());
    });

    tokio::select! {
        result = server.into_future() => result.context("server error")?,
        () = async {
            match drain_rx.await {
                Ok(()) => tokio::time::sleep(SHUTDOWN_DRAIN).await,
                Err(_) => std::future::pending().await,
            }
        } => warn!("in-flight requests did not finish within {}s", SHUTDOWN_DRAIN.as_secs()),
    }
    if let Some(advertisement) = advertisement {
        tokio::task::spawn_blocking(move || advertisement.stop()).await?;
    }
    state.transcoder.shutdown();
    state.metadata.local_ai.stop().await;
    state.remote.stop().await;
    state.torrents.restart().await;
    state.db.close().await;
    info!("stopped");
    Ok(if state.restart.load(std::sync::atomic::Ordering::SeqCst) {
        Exit::Restart
    } else {
        Exit::Stopped
    })
}

/// Started by the Lithium Server app: when that app is gone (quit without stopping the server, or
/// crashed), the server stops gracefully instead of running on alone and holding the port.
/// shortcut: Unix only (the parent changes when it exits); Windows would need a job object.
fn stop_with_parent(shutdown: Arc<tokio::sync::Notify>) {
    #[cfg(unix)]
    tokio::spawn(async move {
        let parent = std::os::unix::process::parent_id();
        loop {
            tokio::time::sleep(Duration::from_secs(2)).await;
            if std::os::unix::process::parent_id() != parent {
                warn!("the Lithium Server app is gone: stopping");
                shutdown.notify_one();
                return;
            }
        }
    });
    #[cfg(not(unix))]
    drop(shutdown);
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut signal) => {
                signal.recv().await;
            }
            Err(_) => std::future::pending().await,
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        () = ctrl_c => {},
        () = terminate => {},
    }
}
