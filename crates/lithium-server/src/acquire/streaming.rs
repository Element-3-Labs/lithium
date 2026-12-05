//! Torrent streams over HTTP: range responses from librqbit's streaming reader (which fetches the
//! pieces at the read position first), and a loopback-only server that FFmpeg and ffprobe read.

use std::net::SocketAddr;
use std::path::Path;
use std::sync::Arc;

use anyhow::Result;
use axum::Router;
use axum::body::Body;
use axum::extract::{Path as UrlPath, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncSeek, AsyncSeekExt};
use tokio_util::io::ReaderStream;

use super::torrents::Engine;
use crate::library::{LibraryKind, parse};

/// librqbit's streaming reader (its type isn't exported), or any seekable reader.
pub trait ReadSeek: AsyncRead + AsyncSeek + Send {}
impl<T: AsyncRead + AsyncSeek + Send> ReadSeek for T {}

/// A readable torrent file: its reader, length and name.
pub struct Stream {
    pub reader: std::pin::Pin<Box<dyn ReadSeek>>,
    pub len: u64,
    pub name: String,
}

/// A byte range, both ends included.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ByteRange {
    pub start: u64,
    pub end: u64,
}

/// A range outside the body (`416`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Unsatisfiable;

/// Parses a single `Range: bytes=…` header for a body of `len` bytes.
/// `Ok(None)`: no (or an unsupported multi-part) range, serve everything. `Err`: unsatisfiable.
pub fn parse_range(value: Option<&str>, len: u64) -> Result<Option<ByteRange>, Unsatisfiable> {
    let Some(spec) = value.and_then(|v| v.trim().strip_prefix("bytes=")) else {
        return Ok(None);
    };
    if spec.contains(',') {
        return Ok(None);
    }
    let (start, end) = spec.split_once('-').ok_or(Unsatisfiable)?;
    let (start, end) = match (start.trim(), end.trim()) {
        ("", suffix) => {
            let n: u64 = suffix.parse().map_err(|_| Unsatisfiable)?;
            if n == 0 || len == 0 {
                return Err(Unsatisfiable);
            }
            (len.saturating_sub(n), len - 1)
        }
        (start, "") => (
            start.parse().map_err(|_| Unsatisfiable)?,
            len.saturating_sub(1),
        ),
        (start, end) => {
            let end: u64 = end.parse().map_err(|_| Unsatisfiable)?;
            (
                start.parse().map_err(|_| Unsatisfiable)?,
                end.min(len.saturating_sub(1)),
            )
        }
    };
    if start >= len || start > end {
        return Err(Unsatisfiable);
    }
    Ok(Some(ByteRange { start, end }))
}

pub(crate) fn content_type(name: &str) -> &'static str {
    match Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        Some("mp4" | "m4v") => "video/mp4",
        Some("mkv") => "video/x-matroska",
        Some("webm") => "video/webm",
        Some("avi") => "video/x-msvideo",
        Some("mov") => "video/quicktime",
        Some("ts" | "m2ts") => "video/mp2t",
        Some("mp3") => "audio/mpeg",
        Some("flac") => "audio/flac",
        Some("m4a" | "aac" | "alac") => "audio/mp4",
        Some("ogg" | "oga" | "opus") => "audio/ogg",
        Some("wav") => "audio/wav",
        _ => "application/octet-stream",
    }
}

/// A `200` or `206` streaming response for `stream`, honouring the request's `Range`.
pub async fn respond(stream: Stream, headers: &HeaderMap) -> Response {
    let Stream {
        mut reader,
        len,
        name,
    } = stream;
    let range = parse_range(
        headers.get(header::RANGE).and_then(|v| v.to_str().ok()),
        len,
    );
    let mut response_headers = HeaderMap::new();
    response_headers.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    response_headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static(content_type(&name)),
    );
    let (status, start, count) = match range {
        Err(Unsatisfiable) => {
            if let Ok(value) = HeaderValue::from_str(&format!("bytes */{len}")) {
                response_headers.insert(header::CONTENT_RANGE, value);
            }
            return (StatusCode::RANGE_NOT_SATISFIABLE, response_headers).into_response();
        }
        Ok(None) => (StatusCode::OK, 0, len),
        Ok(Some(r)) => {
            if let Ok(value) = HeaderValue::from_str(&format!("bytes {}-{}/{len}", r.start, r.end))
            {
                response_headers.insert(header::CONTENT_RANGE, value);
            }
            (StatusCode::PARTIAL_CONTENT, r.start, r.end - r.start + 1)
        }
    };
    if start > 0 && reader.seek(std::io::SeekFrom::Start(start)).await.is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    response_headers.insert(header::CONTENT_LENGTH, HeaderValue::from(count));
    let body = Body::from_stream(ReaderStream::new(reader.take(count)));
    (status, response_headers, body).into_response()
}

/// The loopback server: `GET /{secret}/{info_hash}/{file}`.
pub struct StreamServer {
    pub addr: SocketAddr,
    secret: String,
}

impl StreamServer {
    pub async fn start(engine: Arc<Engine>) -> Result<Self> {
        let secret = format!(
            "{}{}",
            uuid::Uuid::new_v4().simple(),
            uuid::Uuid::new_v4().simple()
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        let addr = listener.local_addr()?;
        let app = Router::new()
            .route("/{secret}/{hash}/{file}", get(serve))
            .with_state((engine, Arc::<str>::from(secret.as_str())));
        tokio::spawn(axum::serve(listener, app).into_future());
        Ok(Self { addr, secret })
    }

    pub fn url(&self, info_hash: &str, file: usize) -> String {
        format!("http://{}/{}/{info_hash}/{file}", self.addr, self.secret)
    }
}

async fn serve(
    State((engine, secret)): State<(Arc<Engine>, Arc<str>)>,
    UrlPath((given, hash, file)): UrlPath<(String, String, usize)>,
    headers: HeaderMap,
) -> Response {
    if given.as_bytes() != secret.as_bytes() {
        return StatusCode::NOT_FOUND.into_response();
    }
    match engine.open_stream(&hash, file).await {
        Ok(stream) => respond(stream, &headers).await,
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

/// Whether a torrent file is music the player can be given.
pub fn is_audio(name: &str, size: u64) -> bool {
    parse::is_media(LibraryKind::Music, Path::new(name), size)
}

/// Whether a torrent file is a video the player can be given (samples excluded).
pub fn is_video(name: &str, size: u64) -> bool {
    parse::is_media(LibraryKind::Movies, Path::new(name), size)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranges() {
        let r = |s, e| Ok(Some(ByteRange { start: s, end: e }));
        assert_eq!(parse_range(None, 100), Ok(None));
        assert_eq!(parse_range(Some("bytes=0-9"), 100), r(0, 9));
        assert_eq!(parse_range(Some("bytes=90-"), 100), r(90, 99));
        assert_eq!(parse_range(Some("bytes=-10"), 100), r(90, 99));
        assert_eq!(parse_range(Some("bytes=50-500"), 100), r(50, 99));
        assert_eq!(parse_range(Some("bytes=0-1,5-6"), 100), Ok(None));
        assert_eq!(parse_range(Some("bytes=100-"), 100), Err(Unsatisfiable));
        assert_eq!(parse_range(Some("bytes=9-3"), 100), Err(Unsatisfiable));
        assert_eq!(parse_range(Some("bytes=-0"), 100), Err(Unsatisfiable));
        assert_eq!(parse_range(Some("bytes=x-"), 100), Err(Unsatisfiable));
        assert_eq!(parse_range(Some("items=0-1"), 100), Ok(None));
    }

    #[test]
    fn videos() {
        assert!(is_video("Show.S01E01.mkv", 1 << 30));
        assert!(!is_video("sample.mkv", 1 << 20));
        assert!(!is_video("Show.S01E01.srt", 1 << 10));
    }
}
