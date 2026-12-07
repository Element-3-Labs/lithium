//! Control for the app that runs this server (the Lithium Server app): how busy it is, and a
//! graceful shutdown that works on every OS. Only that app can call it: the request must come
//! from this computer and carry the secret the app passed at launch. Anything else gets 404,
//! so the endpoints don't show they exist. Not in the OpenAPI document: no other client uses them.

use std::net::SocketAddr;

use axum::extract::{ConnectInfo, Request, State};
use axum::http::{Extensions, HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Serialize;

use crate::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/v1/manager/state", get(busy))
        .route("/api/v1/manager/shutdown", post(shutdown))
}

#[derive(Debug, Serialize)]
pub struct Busy {
    /// Plays reported in the last minute (direct play included).
    pub streams: i64,
    /// FFmpeg sessions (direct stream and conversions).
    pub transcodes: usize,
    /// Torrents downloading now.
    pub downloads: usize,
}

async fn busy(State(state): State<AppState>, request: Request) -> Response {
    if !allowed(&state, &request) {
        return StatusCode::NOT_FOUND.into_response();
    }
    let streams = sqlx::query_scalar(
        "SELECT count(*) FROM plays WHERE julianday(updated_at) > julianday('now', '-60 seconds')",
    )
    .fetch_one(&state.db)
    .await;
    let downloads = state.torrents.list().await;
    match (streams, downloads) {
        (Ok(streams), Ok(downloads)) => Json(Busy {
            streams,
            transcodes: state.transcoder.active().len(),
            downloads: downloads
                .iter()
                .filter(|d| d.state == "downloading")
                .count(),
        })
        .into_response(),
        _ => StatusCode::SERVICE_UNAVAILABLE.into_response(),
    }
}

async fn shutdown(State(state): State<AppState>, request: Request) -> StatusCode {
    if !allowed(&state, &request) {
        return StatusCode::NOT_FOUND;
    }
    tracing::info!("shutdown asked by the Lithium Server app");
    state.shutdown.notify_one();
    StatusCode::ACCEPTED
}

/// From this computer, with the launch secret. Requests through remote access have no peer
/// address, so they never pass.
fn allowed(state: &AppState, request: &Request) -> bool {
    is_manager(state, request.extensions(), request.headers())
}

/// Whether a request comes from the app that manages this server: a loopback peer carrying the
/// launch secret as its bearer token. Backups and restore accept it too (`api::backups`).
pub fn is_manager(state: &AppState, extensions: &Extensions, headers: &HeaderMap) -> bool {
    let Some(secret) = &state.config.manager_secret else {
        return false;
    };
    let local = extensions
        .get::<ConnectInfo<SocketAddr>>()
        .is_some_and(|ConnectInfo(peer)| peer.ip().is_loopback());
    let given = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "));
    local && given.is_some_and(|given| same(given.as_bytes(), secret.0.as_bytes()))
}

/// Compares in constant time for equal lengths, so timing doesn't reveal the secret.
fn same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0, |acc, (x, y)| acc | (x ^ y)) == 0
}

#[cfg(test)]
mod tests {
    use super::same;

    #[test]
    fn compares_secrets() {
        assert!(same(b"abc", b"abc"));
        assert!(!same(b"abc", b"abd"));
        assert!(!same(b"abc", b"abcd"));
        assert!(!same(b"", b"a"));
    }
}
