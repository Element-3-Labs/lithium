//! Media: songs streamed (the original file, or converted with FFmpeg), downloads, cover art and
//! lyrics.

use std::process::Stdio;

use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{header, request::Parts};
use axum::response::{IntoResponse, Response};
use futures_util::StreamExt;
use serde_json::{Value, json};

use super::browse::{self, Bind, SongRow, fetch};
use super::{Fail, GENERIC, NOT_ALLOWED, Params, Reply};
use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::ApiPath;

/// Bitrate of a conversion when the client names none, in kbit/s.
const DEFAULT_KBPS: i64 = 192;

/// What FFmpeg makes of a song: its codec arguments, container and MIME type.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Target {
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

    fn content_type(self) -> &'static str {
        match self {
            Self::Mp3 => "audio/mpeg",
            Self::Opus => "audio/ogg",
            Self::Aac => "audio/aac",
        }
    }

    /// Whether the original file already is this format.
    fn is(self, suffix: &str, codec: Option<&str>) -> bool {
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
fn conversion(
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

/// `stream` and `download` (`download`: always the original, with the person's download right).
pub(crate) async fn stream(
    state: &AppState,
    user: &CurrentUser,
    params: &Params,
    parts: Parts,
    download: bool,
) -> Result<Response, Fail> {
    let song = browse::one_song(state, user, params.id("id")?).await?;
    let (Some(file_id), Some(path)) = (song.file_id, song.path.as_deref()) else {
        return Err(Fail::not_found());
    };
    if download {
        let allowed: bool =
            sqlx::query_scalar("SELECT allow_downloads FROM libraries WHERE id = ?")
                .bind(song.library_id)
                .fetch_one(&state.db)
                .await?;
        if !(allowed && user.user.can_download) {
            return Err(Fail::new(NOT_ALLOWED, "Downloads aren't allowed"));
        }
    }
    let max_kbps = params.int("maxBitRate")?.unwrap_or(0);
    let convert = (!download)
        .then(|| {
            conversion(
                params.get("format"),
                max_kbps,
                &browse::suffix(path),
                song.codec.as_deref(),
                song.bitrate,
            )
        })
        .flatten();
    let Some((target, kbps)) = convert else {
        // The file as it is, with ranges, through the same checks as the web player's.
        let request = Request::from_parts(parts, Body::empty());
        let response = crate::api::files::stream(
            State(state.clone()),
            user.clone(),
            ApiPath(file_id),
            request,
        )
        .await?;
        // Named after the Subsonic app (`c`); the read above had no device.
        state
            .analysis
            .playing(user.user.id, file_id, 0, params.get("c"));
        return Ok(if download {
            let name = std::path::Path::new(path)
                .file_name()
                .map(|n| n.to_string_lossy().replace('"', ""))
                .unwrap_or_default();
            let mut response = response;
            if let Ok(value) = format!("attachment; filename=\"{name}\"").parse() {
                response
                    .headers_mut()
                    .insert(header::CONTENT_DISPOSITION, value);
            }
            response
        } else {
            response
        });
    };
    let who = (user.user.id, params.get("c"));
    convert_song(
        state,
        &song,
        who,
        path,
        target,
        kbps,
        params.int("timeOffset")?,
    )
    .await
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
async fn convert_song(
    state: &AppState,
    song: &SongRow,
    // The person, and their Subsonic app.
    (user_id, client): (i64, Option<&str>),
    path: &str,
    target: Target,
    kbps: i64,
    offset: Option<i64>,
) -> Result<Response, Fail> {
    if !state.shares.exists(path).await {
        state.scanner.request(song.library_id);
        return Err(Fail::not_found());
    }
    if let Some(file_id) = song.file_id {
        state.analysis.playing(user_id, file_id, 0, client);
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
        tracing::warn!(error = %e, "ffmpeg can't start for a Subsonic stream");
        Fail::new(GENERIC, "The server can't convert music right now")
    })?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| Fail::new(GENERIC, "The server can't convert music right now"))?;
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

/// The picture of an item (`id`), resized to `size`. Music with only a drawn cover has none.
pub(crate) async fn cover_art(
    state: &AppState,
    user: &CurrentUser,
    params: &Params,
) -> Result<Response, Fail> {
    let id = params.id("id")?;
    crate::api::items::visible_item(state, user, id).await?;
    let size = params
        .int("size")?
        .filter(|s| *s > 0)
        .map(|s| s.min(4096) as u32);
    let (bytes, content_type) = crate::api::items::image_file(state, id, "poster", size, false)
        .await?
        .filter(|(_, content_type)| *content_type != "image/svg+xml")
        .ok_or_else(Fail::not_found)?;
    Ok((
        [
            (header::CONTENT_TYPE, content_type),
            (header::CACHE_CONTROL, "private, max-age=604800"),
        ],
        bytes,
    )
        .into_response())
}

/// The song's lyrics: beside it, in its tags, or kept by the server (as Lithium shows them).
async fn read_lyrics(
    state: &AppState,
    song: &SongRow,
) -> Result<Option<crate::library::lyrics::Lyrics>, Fail> {
    let Some(path) = song.path.clone() else {
        return Ok(None);
    };
    Ok(crate::api::items::own_lyrics(state, song.id, path).await?)
}

/// OpenSubsonic `songLyrics`: synced lines when timed, else the plain lines.
pub(crate) async fn lyrics_by_song(state: &AppState, user: &CurrentUser, params: &Params) -> Reply {
    let song = browse::one_song(state, user, params.id("id")?).await?;
    let structured: Vec<Value> = match read_lyrics(state, &song).await? {
        None => Vec::new(),
        Some(lyrics) => {
            let (synced, lines): (bool, Vec<Value>) = match (&lyrics.synced, &lyrics.plain) {
                (Some(synced), _) => (
                    true,
                    synced
                        .iter()
                        .map(|l| json!({ "start": l.at_ms, "value": l.text }))
                        .collect(),
                ),
                (None, Some(plain)) => (
                    false,
                    plain.lines().map(|l| json!({ "value": l })).collect(),
                ),
                (None, None) => (false, Vec::new()),
            };
            vec![json!({
                "displayArtist": song.artist.as_deref().unwrap_or(""),
                "displayTitle": song.title,
                "lang": "und",
                "offset": 0,
                "synced": synced,
                "line": lines,
            })]
        }
    };
    Ok(json!({ "lyricsList": { "structuredLyrics": structured } }))
}

/// `getLyrics`: the plain lyrics of the first song with this title (and artist, when given).
pub(crate) async fn lyrics(state: &AppState, user: &CurrentUser, params: &Params) -> Reply {
    let Some(title) = params.get("title").filter(|t| !t.is_empty()) else {
        return Ok(json!({ "lyrics": {} }));
    };
    let artist = params.get("artist").unwrap_or("");
    let songs: Vec<SongRow> = fetch(
        state,
        &browse::song_sql(
            user,
            "AND lower(i.title) = lower(?1) AND (?2 = '' OR lower(ar.title) = lower(?2))
             ORDER BY i.id LIMIT 5",
        ),
        vec![Bind::Text(title.to_owned()), Bind::Text(artist.to_owned())],
    )
    .await?;
    for song in &songs {
        if let Some(lyrics) = read_lyrics(state, song).await?
            && let Some(plain) = lyrics.plain
        {
            return Ok(json!({ "lyrics": {
                "artist": song.artist,
                "title": song.title,
                "value": plain,
            } }));
        }
    }
    Ok(json!({ "lyrics": {} }))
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
