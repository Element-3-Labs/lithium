//! Remote access over iroh: the server's key is its iroh node id. The HTTP API is served on QUIC
//! streams (one HTTP/1.1 connection per bi-directional stream), so apps and other servers reach it
//! from anywhere by key, with hole punching, relays and router port mapping.

use std::net::SocketAddr;
use std::path::Path;
use std::sync::Mutex;

use anyhow::{Context, Result, anyhow};
use axum::Router;
use axum::body::Body;
use axum::http::{Request, Response};
use iroh::endpoint::{Connection, presets};
use iroh::{Endpoint, EndpointAddr, EndpointId, RelayMode, RelayUrl, SecretKey};
use serde::Serialize;
use tower::ServiceExt;
use tracing::{info, warn};
use utoipa::ToSchema;

use crate::identity::ServerKey;

pub const ALPN: &[u8] = b"lithium/1";
pub const SETTING_ENABLED: &str = "remote_access";
pub const SETTING_RELAY: &str = "remote_relay";

/// The verified key (z-base-32) of the node that sent a request over iroh.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemotePeer(pub String);

/// How the endpoint connects to the world.
#[derive(Debug, Clone, Default)]
pub struct Network {
    /// Tests: no relays, no DNS publishing, loopback only.
    pub offline: bool,
    /// A self-hosted relay instead of n0's.
    pub relay: Option<String>,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct RemoteStatus {
    pub enabled: bool,
    /// The server key, as other servers and apps dial it.
    pub node_id: String,
    /// Home relay, once connected.
    pub relay: Option<String>,
    /// Addresses others can reach directly (LAN, or public when the router maps a port).
    pub addresses: Vec<String>,
    /// A custom relay URL; none uses n0's public relays.
    pub custom_relay: Option<String>,
    /// Why remote access isn't running.
    pub error: Option<String>,
}

struct Running {
    endpoint: Endpoint,
    accept: tokio::task::JoinHandle<()>,
}

#[derive(Default)]
pub struct Remote {
    /// Addresses of servers met before (or given by tests), tried before a lookup by key.
    known: Mutex<std::collections::HashMap<EndpointId, EndpointAddr>>,
    /// The API served over iroh (set once the router is built).
    app: Mutex<Option<Router>>,
    running: tokio::sync::Mutex<Option<Running>>,
    error: Mutex<Option<String>>,
}

fn secret(data_dir: &Path) -> Result<SecretKey> {
    Ok(SecretKey::from_bytes(
        &ServerKey::load_or_create(data_dir)?.secret_bytes(),
    ))
}

impl Remote {
    pub fn set_app(&self, app: Router) {
        *self.app.lock().expect("remote app") = Some(app);
    }

    /// (Re)starts the endpoint serving the API. An error is kept for the status, not fatal.
    pub async fn start(&self, data_dir: &Path, network: Network) {
        self.stop().await;
        let Some(app) = self.app.lock().expect("remote app").clone() else {
            return;
        };
        let result = async {
            let mut builder = if network.offline {
                Endpoint::builder(presets::Minimal)
                    .relay_mode(RelayMode::Disabled)
                    .bind_addr(SocketAddr::from(([127, 0, 0, 1], 0)))
                    .map_err(|e| anyhow!("{e}"))?
            } else {
                Endpoint::builder(presets::N0)
            };
            if let Some(relay) = &network.relay {
                let url: RelayUrl = relay.parse().map_err(|e| anyhow!("bad relay URL: {e}"))?;
                builder = builder.relay_mode(RelayMode::custom([url]));
            }
            let endpoint = builder
                .secret_key(secret(data_dir)?)
                .alpns(vec![ALPN.to_vec()])
                .bind()
                .await
                .map_err(|e| anyhow!("cannot start remote access: {e}"))?;
            let accepting = endpoint.clone();
            let accept = tokio::spawn(async move { accept_loop(accepting, app).await });
            Ok::<_, anyhow::Error>(Running { endpoint, accept })
        }
        .await;
        match result {
            Ok(running) => {
                info!(node_id = %running.endpoint.id().to_z32(), "remote access on");
                *self.error.lock().expect("remote error") = None;
                *self.running.lock().await = Some(running);
            }
            Err(e) => {
                warn!(error = format!("{e:#}"), "remote access unavailable");
                *self.error.lock().expect("remote error") = Some(format!("{e:#}"));
            }
        }
    }

    pub async fn stop(&self) {
        if let Some(running) = self.running.lock().await.take() {
            running.accept.abort();
            running.endpoint.close().await;
        }
    }

    pub async fn status(
        &self,
        enabled: bool,
        node_id: &str,
        custom_relay: Option<String>,
    ) -> RemoteStatus {
        let running = self.running.lock().await;
        let addr = running.as_ref().map(|r| r.endpoint.addr());
        RemoteStatus {
            enabled,
            node_id: node_id.to_owned(),
            relay: addr
                .as_ref()
                .and_then(|a| a.relay_urls().next().map(ToString::to_string)),
            addresses: addr
                .as_ref()
                .map(|a| a.ip_addrs().map(ToString::to_string).collect())
                .unwrap_or_default(),
            custom_relay,
            error: self.error.lock().expect("remote error").clone(),
        }
    }

    /// The endpoint's address with its direct addresses (tests dial it without lookups).
    pub async fn addr(&self) -> Option<EndpointAddr> {
        self.running
            .lock()
            .await
            .as_ref()
            .map(|r| r.endpoint.addr())
    }

    /// Remembers how to reach a server directly.
    pub fn remember(&self, addr: EndpointAddr) {
        self.known
            .lock()
            .expect("address book")
            .insert(addr.id, addr);
    }

    /// Sends an HTTP request to another Lithium server over iroh.
    pub async fn request(
        &self,
        peer: impl Into<EndpointAddr>,
        request: Request<Body>,
    ) -> Result<Response<hyper::body::Incoming>> {
        let mut peer: EndpointAddr = peer.into();
        if peer.addrs.is_empty()
            && let Some(known) = self.known.lock().expect("address book").get(&peer.id)
        {
            peer = known.clone();
        }
        let endpoint = self
            .running
            .lock()
            .await
            .as_ref()
            .map(|r| r.endpoint.clone())
            .context("remote access is off")?;
        let connection = endpoint
            .connect(peer, ALPN)
            .await
            .map_err(|e| anyhow!("cannot reach the server: {e}"))?;
        let (send, recv) = connection.open_bi().await?;
        let io = hyper_util::rt::TokioIo::new(tokio::io::join(recv, send));
        let (mut sender, driver) = hyper::client::conn::http1::handshake(io).await?;
        tokio::spawn(async move {
            let _ = driver.await;
        });
        Ok(sender.send_request(request).await?)
    }
}

/// Whether remote access is on (it is unless turned off).
pub async fn enabled(db: &sqlx::SqlitePool) -> Result<bool> {
    Ok(crate::metadata::setting(db, SETTING_ENABLED)
        .await?
        .as_deref()
        != Some("off"))
}

/// The network options: `base` (tests) plus the configured relay.
pub async fn network(db: &sqlx::SqlitePool, base: &Network) -> Result<Network> {
    Ok(Network {
        offline: base.offline,
        relay: crate::metadata::setting(db, SETTING_RELAY).await?,
    })
}

/// Parses a server key (z-base-32) into an iroh node id.
pub fn node_id(key: &str) -> Result<EndpointId> {
    EndpointId::from_z32(key.trim()).map_err(|e| anyhow!("not a server key: {e}"))
}

async fn accept_loop(endpoint: Endpoint, app: Router) {
    while let Some(incoming) = endpoint.accept().await {
        let app = app.clone();
        tokio::spawn(async move {
            match incoming.await {
                Ok(connection) => serve(connection, app).await,
                Err(e) => warn!(error = %e, "remote connection failed"),
            }
        });
    }
}

/// Serves HTTP/1.1 on each bi-directional stream of a connection, tagging requests with the peer.
async fn serve(connection: Connection, app: Router) {
    let peer = connection.remote_id().to_z32();
    while let Ok((send, recv)) = connection.accept_bi().await {
        let app = app.clone();
        let peer = peer.clone();
        tokio::spawn(async move {
            let io = hyper_util::rt::TokioIo::new(tokio::io::join(recv, send));
            let service =
                hyper::service::service_fn(move |mut request: Request<hyper::body::Incoming>| {
                    request.extensions_mut().insert(RemotePeer(peer.clone()));
                    app.clone().oneshot(request.map(Body::new))
                });
            if let Err(e) = hyper::server::conn::http1::Builder::new()
                .serve_connection(io, service)
                .with_upgrades()
                .await
            {
                tracing::debug!(error = %e, "remote stream ended");
            }
        });
    }
}
