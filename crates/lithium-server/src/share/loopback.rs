//! Byte ranges of share files over HTTP: for players (direct play through the public API) and for
//! FFmpeg and ffprobe through a listener on 127.0.0.1 only, behind a token bound to one path
//! that expires in a day (see [`Shares::input`]).

use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use axum::Router;
use axum::body::Body;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use serde::Deserialize;

use super::{Shares, is_share, secrets};
use crate::acquire::streaming::{Unsatisfiable, content_type, parse_range};

/// Bytes per read while streaming.
const PIECE: u64 = 1 << 20;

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
    let (shares, path) = (Arc::clone(shares), path.to_owned());
    let body = futures_util::stream::unfold((reader, start), move |(reader, at)| {
        let (head, shares, path) = (head.clone(), Arc::clone(&shares), path.clone());
        async move {
            if at >= end {
                return None;
            }
            // From the kept start while it lasts.
            if let Some(head) = head.as_ref().filter(|h| at < h.bytes.len() as u64) {
                let to = (head.bytes.len() as u64).min(end);
                return Some((
                    Ok(head.bytes[at as usize..to as usize].to_vec()),
                    (reader, to),
                ));
            }
            let reader = match reader {
                Some(reader) => reader,
                None => match shares.reader(&path).await {
                    Ok(reader) => reader,
                    Err(e) => return Some((Err(e), (None, end))),
                },
            };
            match reader.read_at(at, PIECE.min(end - at)).await {
                Ok(bytes) if bytes.is_empty() => None,
                Ok(bytes) => {
                    let next = at + bytes.len() as u64;
                    Some((Ok::<_, std::io::Error>(bytes), (Some(reader), next)))
                }
                // The share stopped answering: the body ends with an error, the request doesn't hang.
                Err(e) => Some((Err(e), (Some(reader), end))),
            }
        }
    });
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
