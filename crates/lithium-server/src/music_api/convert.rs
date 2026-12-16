//! Songs converted by FFmpeg for music apps that can't play the original (or ask for less),
//! and the original file as it is.

use std::process::Stdio;

use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{HeaderMap, StatusCode, header, request::Parts};
use axum::response::{IntoResponse, Response};
use futures_util::StreamExt;

use super::SongRow;
use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiPath};

/// Bitrate of a conversion when the client names none, in kbit/s.
const DEFAULT_KBPS: i64 = 192;

/// What FFmpeg makes of a song: its codec arguments, container and MIME type.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Target {
    Mp3,
    Opus,
    /// FFmpeg's own AAC encoder, in ADTS: the fallback when FFmpeg lacks LAME or libopus (the
    /// FFmpeg Lithium downloads has neither).
    Aac,
}

impl Target {
    fn encoder(self) -> &'static str {
        match self {
            Self::Mp3 => "libmp3lame",
            Self::Opus => "libopus",
            Self::Aac => "aac",
        }
    }

    fn args(self) -> [&'static str; 4] {
        let format = match self {
            Self::Mp3 => "mp3",
            Self::Opus => "ogg",
            Self::Aac => "adts",
        };
        ["-c:a", self.encoder(), "-f", format]
    }

    pub(crate) fn content_type(self) -> &'static str {
        match self {
            Self::Mp3 => "audio/mpeg",
            Self::Opus => "audio/ogg",
            Self::Aac => "audio/aac",
        }
    }

    /// Whether the original file already is this format.
    pub(crate) fn is(self, suffix: &str, codec: Option<&str>) -> bool {
        match self {
            Self::Mp3 => suffix == "mp3",
            Self::Opus => suffix == "opus" || codec == Some("opus"),
            Self::Aac => suffix == "aac" || codec == Some("aac"),
        }
    }
}

/// The conversion to make, if any, and its bitrate: none when the original fits what's asked
/// (`format` `raw`, or no format and no `maxBitRate` under the file's, or already the format
/// within the bitrate). Unknown formats are treated as no format.
pub(crate) fn conversion(
    format: Option<&str>,
    max_kbps: i64,
    suffix: &str,
    codec: Option<&str>,
    file_bps: Option<i64>,
) -> Option<(Target, i64)> {
    let target = match format {
        Some("raw") => return None,
        Some("mp3") => Some(Target::Mp3),
        Some("opus") => Some(Target::Opus),
        Some("aac") => Some(Target::Aac),
        _ => None,
    };
    let within = max_kbps <= 0 || file_bps.is_some_and(|bps| bps <= max_kbps * 1000);
    // Without a known bitrate the file is served as it is, unless another format is asked.
    let over = max_kbps > 0 && file_bps.is_some_and(|bps| bps > max_kbps * 1000);
    let kbps = if max_kbps > 0 { max_kbps } else { DEFAULT_KBPS }.clamp(32, 320);
    match target {
        Some(target) if target.is(suffix, codec) && within => None,
        Some(target) => Some((target, kbps)),
        None if over => Some((Target::Mp3, kbps)),
        None => None,
    }
}

fn cannot_convert() -> ApiError {
    ApiError::Rejected(
        StatusCode::SERVICE_UNAVAILABLE,
        "The server can't convert music right now".into(),
    )
}

/// The song's file as it is, with ranges, through the same checks as the web player's;
/// `attachment`: named as a download. `client` names the app (the read has no device).
pub(crate) async fn original(
    state: &AppState,
    user: &CurrentUser,
    song: &SongRow,
    parts: Parts,
    client: Option<&str>,
    attachment: bool,
) -> Result<Response, ApiError> {
    let (Some(file_id), Some(path)) = (song.file_id, song.path.as_deref()) else {
        return Err(ApiError::NotFound);
    };
    if file_id < 0 {
        // A linked server's song is streamed, never handed over as a file.
        if attachment {
            return Err(ApiError::Forbidden);
        }
        return crate::linked::song(state, user, -file_id, None, &parts.headers).await;
    }
    let request = Request::from_parts(parts, Body::empty());
    let mut response = crate::api::files::stream(
        State(state.clone()),
        user.clone(),
        ApiPath(file_id),
        request,
    )
    .await?;
    state.analysis.playing(user.user.id, file_id, 0, client);
    if attachment {
        let name = std::path::Path::new(path)
            .file_name()
            .map(|n| n.to_string_lossy().replace('"', ""))
            .unwrap_or_default();
        if let Ok(value) = format!("attachment; filename=\"{name}\"").parse() {
            response
                .headers_mut()
                .insert(header::CONTENT_DISPOSITION, value);
        }
    }
    Ok(response)
}

/// Whether the person may download the song: the server's right and the library's switch.
pub(crate) async fn may_download(
    state: &AppState,
    user: &CurrentUser,
    song: &SongRow,
) -> Result<bool, ApiError> {
    let allowed: bool = sqlx::query_scalar("SELECT allow_downloads FROM libraries WHERE id = ?")
        .bind(song.library_id)
        .fetch_one(&state.db)
        .await?;
    Ok(allowed && user.user.can_download)
}

/// FFmpeg's encoder list (`ffmpeg -encoders`), read once.
static ENCODERS: tokio::sync::OnceCell<String> = tokio::sync::OnceCell::const_new();

/// `target`, or AAC when this FFmpeg can't encode it.
async fn available(ffmpeg: &std::path::Path, target: Target) -> Target {
    let list = ENCODERS
        .get_or_init(|| async {
            tokio::process::Command::new(ffmpeg)
                .args(["-hide_banner", "-encoders"])
                .output()
                .await
                .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
                .unwrap_or_default()
        })
        .await;
    let found = list
        .lines()
        .any(|line| line.split_whitespace().nth(1) == Some(target.encoder()));
    if found { target } else { Target::Aac }
}

/// The song converted by FFmpeg, streamed as it is made; FFmpeg stops when the client goes.
pub(crate) async fn convert_song(
    state: &AppState,
    song: &SongRow,
    // The person, and their music app.
    (user, client): (&CurrentUser, Option<&str>),
    path: &str,
    target: Target,
    kbps: i64,
    offset: Option<i64>,
) -> Result<Response, ApiError> {
    if let Some(source) = song.file_id.filter(|id| *id < 0) {
        let convert = Some((kbps, offset));
        return crate::linked::song(state, user, -source, convert, &HeaderMap::new()).await;
    }
    if !state.shares.exists(path).await {
        state.scanner.request(song.library_id);
        return Err(ApiError::NotFound);
    }
    if let Some(file_id) = song.file_id {
        state.analysis.playing(user.user.id, file_id, 0, client);
    }
    let target = available(&state.transcoder.ffmpeg, target).await;
    let mut command = tokio::process::Command::new(&state.transcoder.ffmpeg);
    command.args(["-v", "error", "-nostdin"]);
    if let Some(offset) = offset.filter(|o| *o > 0) {
        command.args(["-ss", &offset.to_string()]);
    }
    command
        .arg("-i")
        .arg(state.shares.input(path))
        .args(["-map", "0:a:0", "-vn", "-map_metadata", "-1"])
        .args(target.args())
        .args(["-b:a", &format!("{kbps}k"), "pipe:1"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    let mut child = command.spawn().map_err(|e| {
        tracing::warn!(error = %e, "ffmpeg can't start for a music app's stream");
        cannot_convert()
    })?;
    let stdout = child.stdout.take().ok_or_else(cannot_convert)?;
    // The child lives as long as the body: a client that stops listening stops FFmpeg.
    let body = tokio_util::io::ReaderStream::new(stdout).map(move |chunk| {
        let _ = &child;
        chunk
    });
    Ok((
        [(header::CONTENT_TYPE, target.content_type())],
        Body::from_stream(body),
    )
        .into_response())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_original_unless_asked_otherwise() {
        // No format, no limit: as it is.
        assert_eq!(
            conversion(None, 0, "flac", Some("flac"), Some(900_000)),
            None
        );
        assert_eq!(
            conversion(Some("raw"), 128, "flac", None, Some(900_000)),
            None
        );
        // A limit under the file's bitrate: MP3 at the limit.
        assert_eq!(
            conversion(None, 128, "flac", None, Some(900_000)),
            Some((Target::Mp3, 128))
        );
        // Within the limit, or the bitrate unknown: as it is.
        assert_eq!(conversion(None, 320, "mp3", None, Some(256_000)), None);
        assert_eq!(conversion(None, 128, "flac", None, None), None);
        // Another format: converted, at 192 by default, clamped to 32–320.
        assert_eq!(
            conversion(Some("mp3"), 0, "flac", None, None),
            Some((Target::Mp3, 192))
        );
        assert_eq!(
            conversion(Some("opus"), 1000, "mp3", None, Some(128_000)),
            Some((Target::Opus, 320))
        );
        // Already that format and within the limit: as it is; over it: converted.
        assert_eq!(conversion(Some("mp3"), 0, "mp3", None, Some(320_000)), None);
        assert_eq!(
            conversion(Some("mp3"), 128, "mp3", None, Some(320_000)),
            Some((Target::Mp3, 128))
        );
        assert_eq!(conversion(Some("opus"), 0, "ogg", Some("opus"), None), None);
        assert_eq!(
            conversion(Some("aac"), 0, "flac", None, None),
            Some((Target::Aac, 192))
        );
        // An unknown format is no format.
        assert_eq!(conversion(Some("wma"), 0, "flac", None, None), None);
    }
}
