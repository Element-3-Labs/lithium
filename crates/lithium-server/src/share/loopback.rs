//! Byte ranges of share files over HTTP: for players (direct play through the public API) and for
//! FFmpeg and ffprobe through a listener on 127.0.0.1 only, behind a token bound to one path
//! that expires in a day (see [`Shares::input`]).

use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use axum::Router;
use axum::body::Body;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use futures_util::StreamExt;
use serde::Deserialize;

use super::{Shares, is_share, secrets};
use crate::acquire::streaming::{Unsatisfiable, content_type, parse_range};

/// Bytes per read while streaming.
const PIECE: u64 = 1 << 20;
/// Pieces read from the share at once, in order, while earlier ones are sent.
const READ_AHEAD: usize = 4;
/// How long a file being read waits for its share to answer again (a NAS that restarts or wakes up).
const LOST: Duration = Duration::from_secs(180);

/// A share file read in pieces, opened when first needed and again after its connection is lost: a
/// cut halfway would otherwise end the film there (FFmpeg takes the end of its input for the film's).
struct Source {
    shares: Arc<Shares>,
    path: String,
    reader: tokio::sync::Mutex<Option<Arc<super::Reader>>>,
}

impl Source {
    async fn reader(&self) -> std::io::Result<Arc<super::Reader>> {
        let mut open = self.reader.lock().await;
        if let Some(reader) = &*open {
            return Ok(Arc::clone(reader));
        }
        let reader = Arc::new(self.shares.reader(&self.path).await?);
        *open = Some(Arc::clone(&reader));
        Ok(reader)
    }

    /// Reads once; a reader whose connection is lost isn't used again.
    async fn try_read(&self, at: u64, len: u64) -> std::io::Result<Vec<u8>> {
        let reader = self.reader().await?;
        let read = reader.read_at(at, len).await;
        if read.as_ref().is_err_and(super::unreachable) {
            let mut open = self.reader.lock().await;
            // The first piece to fail drops it; the others may already have a new one.
            if open.as_ref().is_some_and(|r| Arc::ptr_eq(r, &reader)) {
                *open = None;
                self.shares.forget(reader.share).await;
            }
        }
        read
    }

    async fn read(&self, at: u64, len: u64) -> std::io::Result<Vec<u8>> {
        let mut lost: Option<Instant> = None;
        let mut wait = Duration::from_millis(250);
        loop {
            match self.try_read(at, len).await {
                // Shorter than it said: the body ends with an error rather than hanging.
                Ok(bytes) if bytes.is_empty() => {
                    return Err(std::io::ErrorKind::UnexpectedEof.into());
                }
                Ok(bytes) => {
                    if let Some(since) = lost {
                        tracing::info!(target: "lithium_server::share", path = %self.path, offset = at, lost_ms = since.elapsed().as_millis() as u64, "share file read again after a cut");
                    }
                    return Ok(bytes);
                }
                Err(e) if super::unreachable(&e) => {
                    let since = *lost.get_or_insert_with(|| {
                        tracing::warn!(target: "lithium_server::share", path = %self.path, offset = at, error = %e, "share lost while reading; trying again");
                        Instant::now()
                    });
                    if since.elapsed() + wait > LOST {
                        return Err(e);
                    }
                    tokio::time::sleep(wait).await;
                    wait = (wait * 2).min(Duration::from_secs(5));
                }
                Err(e) => return Err(e),
            }
        }
    }
}

/// A `200`, `206` or `416` response streaming `path` (a share file), honouring `Range`.
pub async fn respond(shares: &Arc<Shares>, path: &str, headers: &HeaderMap) -> Response {
    // Its start kept in memory (a song coming next): no NAS round trip before the first bytes; the
    // file opens on the share only for what follows.
    let head = shares.heads.get(path);
    let reader = match &head {
        Some(_) => None,
        None => match shares.reader(path).await {
            Ok(reader) => Some(reader),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                return StatusCode::NOT_FOUND.into_response();
            }
            Err(e) => {
                tracing::warn!(path, error = %e, "share file unavailable");
                return StatusCode::BAD_GATEWAY.into_response();
            }
        },
    };
    let len = head.as_ref().map_or_else(
        || reader.as_ref().map_or(0, super::Reader::size),
        |h| h.size,
    );
    let mut out = HeaderMap::new();
    out.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    out.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static(content_type(path)),
    );
    let range = parse_range(
        headers.get(header::RANGE).and_then(|v| v.to_str().ok()),
        len,
    );
    let (status, start, count) = match range {
        Err(Unsatisfiable) => {
            if let Ok(value) = HeaderValue::from_str(&format!("bytes */{len}")) {
                out.insert(header::CONTENT_RANGE, value);
            }
            return (StatusCode::RANGE_NOT_SATISFIABLE, out).into_response();
        }
        Ok(None) => (StatusCode::OK, 0, len),
        Ok(Some(r)) => {
            if let Ok(value) = HeaderValue::from_str(&format!("bytes {}-{}/{len}", r.start, r.end))
            {
                out.insert(header::CONTENT_RANGE, value);
            }
            (StatusCode::PARTIAL_CONTENT, r.start, r.end - r.start + 1)
        }
    };
    out.insert(header::CONTENT_LENGTH, HeaderValue::from(count));
    let end = start + count;
    // From the kept start while it lasts; then the share, a few pieces read ahead so the NAS's
    // round trips overlap instead of adding up (the file opens once, when first needed).
    let head_end = head.as_ref().map_or(0, |h| (h.bytes.len() as u64).min(end));
    let kept = head
        .filter(|_| start < head_end)
        .map(|h| Ok::<_, std::io::Error>(h.bytes[start as usize..head_end as usize].to_vec()));
    let from = start.max(head_end);
    let source = Arc::new(Source {
        shares: Arc::clone(shares),
        path: path.to_owned(),
        reader: tokio::sync::Mutex::new(reader.map(Arc::new)),
    });
    let pieces = futures_util::stream::iter((from..end).step_by(PIECE as usize))
        .map(move |at| {
            let source = Arc::clone(&source);
            async move { source.read(at, PIECE.min(end - at)).await }
        })
        .buffered(READ_AHEAD);
    let body = futures_util::stream::iter(kept).chain(pieces);
    (status, out, Body::from_stream(body)).into_response()
}

#[derive(Deserialize)]
struct Token {
    /// Expiry, unix seconds.
    e: u64,
    t: String,
    /// The share path.
    p: String,
}

async fn serve(
    State(shares): State<Arc<Shares>>,
    Query(token): Query<Token>,
    headers: HeaderMap,
) -> Response {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    let expected = shares
        .secrets
        .sign(&format!("{}\n{}", token.e, token.p))
        .unwrap_or_default();
    if token.e < now
        || expected.is_empty()
        || !secrets::same(&expected, &token.t)
        || !is_share(&token.p)
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    respond(&shares, &token.p, &headers).await
}

/// Starts the loopback listener and records its address on `shares`.
pub async fn start(shares: Arc<Shares>) -> std::io::Result<()> {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    shares.set_loopback(listener.local_addr()?);
    let app = Router::new().route("/smb", get(serve)).with_state(shares);
    tokio::spawn(axum::serve(listener, app).into_future());
    Ok(())
}
