//! lithium-server: media library, acquisition and streaming server.

pub mod config;

use std::future::Future;
use std::time::Duration;

use anyhow::{Context, Result};
use axum::Router;
use tokio::net::TcpListener;
use tower_http::trace::{DefaultMakeSpan, DefaultOnResponse, TraceLayer};
use tracing::{Level, info, warn};
use tracing_subscriber::EnvFilter;

use crate::config::{Config, LogFormat};

/// Server version, from Cargo metadata.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/// How long in-flight requests may take to finish after a shutdown signal.
const SHUTDOWN_DRAIN: Duration = Duration::from_secs(10);

/// Installs the global log subscriber (stdout, pretty or JSON lines).
pub fn init_logging(config: &Config) -> Result<()> {
    let filter = EnvFilter::try_new(&config.log)
        .with_context(|| format!("invalid log filter {:?}", config.log))?;
    let builder = tracing_subscriber::fmt().with_env_filter(filter);
    let result = match config.log_format {
        LogFormat::Pretty => builder.try_init(),
        LogFormat::Json => builder.json().try_init(),
    };
    result.map_err(|e| anyhow::anyhow!("cannot install logger: {e}"))
}

/// Builds the HTTP application.
pub fn build_router() -> Router {
    Router::new().layer(
        TraceLayer::new_for_http()
            .make_span_with(DefaultMakeSpan::new().level(Level::INFO))
            .on_response(DefaultOnResponse::new().level(Level::INFO)),
    )
}

/// Runs the server until SIGINT/SIGTERM.
pub async fn run(config: Config) -> Result<()> {
    run_until(config, shutdown_signal()).await
}

/// Runs the server until `shutdown` resolves, then drains in-flight requests.
pub async fn run_until(
    config: Config,
    shutdown: impl Future<Output = ()> + Send + 'static,
) -> Result<()> {
    std::fs::create_dir_all(&config.data_dir)
        .with_context(|| format!("cannot create data directory {}", config.data_dir.display()))?;

    let addr = (config.host, config.port);
    let listener = TcpListener::bind(addr)
        .await
        .with_context(|| format!("cannot listen on {}:{}", config.host, config.port))?;
    info!(address = %listener.local_addr()?, version = VERSION, "lithium-server listening");

    let (drain_tx, drain_rx) = tokio::sync::oneshot::channel();
    let server = axum::serve(listener, build_router()).with_graceful_shutdown(async move {
        shutdown.await;
        info!("shutting down");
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
    info!("stopped");
    Ok(())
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
