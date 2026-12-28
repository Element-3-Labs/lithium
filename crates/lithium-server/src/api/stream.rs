//! Adaptive playback API: decide per client, then serve through a session URL.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock};
use std::time::Duration;

use axum::Json;
use axum::extract::{Query, Request, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::{Deserialize, Serialize};
use tower::ServiceExt;
use tower_http::services::ServeFile;
use utoipa::ToSchema;

use crate::AppState;
use crate::api::files::{media_info, visible_file};
use crate::auth::Admin;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::playback::command;
use crate::playback::decide::{self, Method, PlaybackRequest, codec_name, is_image_subtitle};
use crate::playback::encoders::Encoders;
use crate::playback::session::{Session, SessionInfo, StartError};

/// How long a session's start (then its first playlist request) waits for the first segment.
const FIRST_SEGMENT_WAIT: Duration = Duration::from_secs(20);
/// Segments a growing playlist has before it's first served (see `session_file`).
const MIN_SEGMENTS: usize = 3;
/// How long a playlist request waits for `MIN_SEGMENTS` when it has one: tvOS's player never
/// starts a growing playlist whose first answer took a segment's length (4 s) or more.
const FEWER_SEGMENTS_AFTER: Duration = Duration::from_millis(2500);
/// How long a song's first playlist request waits for the whole song to be converted.
const SONG_WHOLE_WAIT: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct AudioTrack {
    pub index: i64,
    /// e.g. "Dolby Digital 5.1".
    pub name: String,
    pub language: Option<String>,
    pub title: Option<String>,
    pub default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct SubtitleTrack {
    pub index: i64,
    pub language: Option<String>,
    pub title: Option<String>,
    pub forced: bool,
    pub default: bool,
    /// Image subtitles (PGS, VobSub) are burned into the picture when chosen.
    pub image: bool,
    /// WebVTT for text subtitles, timed for this session.
    pub url: Option<String>,
    /// A subtitle file outside the video: next to it, or downloaded by Lithium.
    pub external: bool,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct PlaybackSession {
    pub session_id: String,
    pub method: Method,
    /// `…/file` for direct play, `…/index.m3u8` (HLS media playlist) otherwise. Authorized by the session id.
    pub url: String,
    /// Where this session's timeline starts in the file (seconds).
    pub start: f64,
    pub duration: Option<f64>,
    /// Why this method was chosen, in plain words.
    pub reasons: Vec<String>,
    /// The audio stream being played.
    pub audio_stream: Option<i64>,
    pub audio_tracks: Vec<AudioTrack>,
    pub subtitle_tracks: Vec<SubtitleTrack>,
    /// Where the intro and the credits are, when the server found them.
    #[serde(default)]
    pub markers: Option<crate::markers::Markers>,
}

/// Decides how to play a file on this client and starts a playback session.
#[utoipa::path(
    post,
    path = "/files/{id}/playback",
    operation_id = "start_playback",
    tag = "playback",
    params(("id" = i64, Path, description = "Media file id")),
    request_body = PlaybackRequest,
    responses(
        (status = 200, body = PlaybackSession),
        (status = 404, body = crate::error::Problem),
        (status = 422, description = "This device cannot play the file", body = crate::error::Problem),
        (status = 503, description = "Too many conversions running, or FFmpeg missing", body = crate::error::Problem),
    )
)]
pub async fn start(
    State(state): State<AppState>,
    current: CurrentUser,
    headers: axum::http::HeaderMap,
    ApiPath(id): ApiPath<i64>,
    ApiJson(request): ApiJson<PlaybackRequest>,
) -> Result<Json<PlaybackSession>, ApiError> {
    let lan = request.lan;
    let mut session = start_file(&state, &current, id, request).await?;
    if lan {
        let base =
            crate::api::server_settings::home_address(&state, crate::api::cast::host(&headers))
                .await?
                .ok_or_else(|| {
                    ApiError::BadRequest("the server has no address on the local network".into())
                })?;
        session.on_lan(&base);
    }
    Ok(Json(session))
}

impl PlaybackSession {
    /// Makes the stream and subtitle URLs absolute on `base` (`http://ip:port`), for a device
    /// that fetches them itself.
    pub fn on_lan(&mut self, base: &str) {
        // A linked server's session may already be on that server's own address.
        let rebase = |url: &mut String| {
            if url.starts_with('/') {
                *url = format!("{base}{url}");
            }
        };
        rebase(&mut self.url);
        for track in &mut self.subtitle_tracks {
            if let Some(url) = &mut track.url {
                rebase(url);
            }
        }
    }
}

/// Starts a playback session of file `id` for `current` (its access, age limit, audio language),
/// with the playing device's capabilities in `request`.
pub(crate) async fn start_file(
    state: &AppState,
    current: &CurrentUser,
    id: i64,
    mut request: PlaybackRequest,
) -> Result<PlaybackSession, ApiError> {
    request.preferred_audio_language = current.user.audio_language.clone();
    if let Some(curve) = &request.equalizer {
        curve
            .bands
            .iter()
            .chain([&curve.preamp])
            .try_for_each(|gain| crate::api::equalizer::check_gain(*gain))?;
    }
    if request
        .gain_db
        .is_some_and(|g| !g.is_finite() || !(-40.0..=20.0).contains(&g))
    {
        return Err(ApiError::BadRequest(
            "gain_db is between -40 and 20 dB".into(),
        ));
    }
    crate::parental::may_play_now(&current.user)?;
    if id < 0 {
        return crate::linked::start(state, current, -id, request).await;
    }
    let file = visible_file(state, current, id).await?;
    crate::linked::admit(state, current, id, &mut request).await?;
    let path = file.path.to_string_lossy().into_owned();
    // A known file (its media info cached) isn't checked on its share first: a round trip to a
    // NAS on every start. If it's gone, reading it says so and its library is scanned again.
    if !file.known() && !state.shares.exists(&path).await {
        state.scanner.request(file.library_id);
        return Err(ApiError::NotFound);
    }
    let info = media_info(state, id, &file).await?;
    let decision = decide::decide(&info, &request)
        .map_err(|message| ApiError::Rejected(StatusCode::UNPROCESSABLE_ENTITY, message))?;
    let start = request
        .start
        .unwrap_or(0.0)
        .clamp(0.0, info.duration.unwrap_or(f64::MAX).max(0.0));
    // An optimized version that plays without converting the video takes the file's place.
    let optimized = crate::optimized::for_playback(state, id, &request, &decision).await?;
    let (input, tool_input, plan) = match &optimized {
        Some(o) => (
            o.path.clone(),
            o.path.to_string_lossy().into_owned(),
            &o.decision,
        ),
        None => (file.path.clone(), state.shares.input(&path), &decision),
    };
    let session = state
        .transcoder
        .start(
            (current.user.id, current.session_id),
            id,
            &input,
            &tool_input,
            plan,
            start,
        )
        .await
        .map_err(starting)?;
    let decision = match optimized {
        Some(o) => {
            let _ = session.original.set(file.path.clone());
            // The app knows the library file's tracks: its audio stream, not the copy's.
            let mut decision = o.decision;
            decision.audio = decision
                .audio
                .zip(o.audio)
                .map(|((_, plan), index)| (index, plan));
            decision
        }
        None => decision,
    };
    if info.video.is_empty()
        && let Some(length) = info.duration.map(|d| d - start).filter(|l| *l > 0.0)
    {
        let _ = session.song_length.set(length);
    }
    if let Some(listener) = request.listener {
        let _ = session.listener.set(listener);
    }
    first_segment(&session).await;
    // A song has no subtitles: its folder (on a share, slow to list) isn't looked through.
    let external = if info.video.is_empty() {
        // Its genre (the equalizer's style presets), read now if it's still waiting.
        if let Some(item) =
            sqlx::query_scalar::<_, i64>("SELECT item_id FROM media_files WHERE id = ?")
                .bind(id)
                .fetch_optional(&state.db)
                .await?
        {
            crate::library::genres::read_now(state, vec![item]);
        }
        Vec::new()
    } else {
        crate::subtitles::external(
            &state.db,
            &crate::share::Blocking::new(&state.shares),
            id,
            &file.path,
        )
        .await?
    };
    let mut response = session_response(&session, decision, &info, start, &external);
    response.markers = crate::markers::of_file(&state.db, id).await?;
    Ok(response)
}

/// Waits (up to `FIRST_SEGMENT_WAIT`) until a conversion has written its first segment, or failed:
/// the player's first playlist request is then answered at once (see `FEWER_SEGMENTS_AFTER`).
async fn first_segment(session: &Session) {
    let Some(dir) = &session.dir else { return };
    let deadline = tokio::time::Instant::now() + FIRST_SEGMENT_WAIT;
    while tokio::time::Instant::now() < deadline && session.failed().is_none() {
        let index = tokio::fs::read_to_string(dir.join("index.m3u8"))
            .await
            .unwrap_or_default();
        if index.contains("#EXTINF") {
            return;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

/// Why a session couldn't start, for the client.
pub(crate) fn starting(e: StartError) -> ApiError {
    match e {
        StartError::Busy(_) => ApiError::Rejected(StatusCode::SERVICE_UNAVAILABLE, e.to_string()),
        StartError::Spawn(_) => ApiError::Rejected(
            StatusCode::SERVICE_UNAVAILABLE,
            "FFmpeg is not available on the server, so this file can’t be converted.".into(),
        ),
        StartError::Io(e) => ApiError::Internal(e.into()),
    }
}

/// What the client needs to play a started session: its URL, tracks and the decision's reasons.
pub(crate) fn session_response(
    session: &Session,
    decision: decide::Decision,
    info: &crate::media::MediaInfo,
    start: f64,
    external: &[crate::subtitles::External],
) -> PlaybackSession {
    let base = format!("/api/v1/playback/{}", session.id);
    let url = if decision.method == Method::Direct {
        format!("{base}/file")
    } else if let Some(format) = session.stream_format() {
        format!("{base}/{}", format.name)
    } else {
        // The media playlist: Apple's player rejects HEVC copied from MKV through the master playlist.
        format!("{base}/index.m3u8")
    };
    PlaybackSession {
        session_id: session.id.clone(),
        method: decision.method,
        url,
        start,
        duration: info.duration,
        markers: None,
        reasons: decision.reasons,
        audio_stream: decision.audio.map(|(index, _)| index),
        audio_tracks: info
            .audio
            .iter()
            .map(|a| AudioTrack {
                index: a.index,
                name: match a.channels {
                    Some(1) => format!("{} mono", codec_name(&a.codec)),
                    Some(2) | None => format!("{} stereo", codec_name(&a.codec)),
                    Some(n) => format!("{} {}.1", codec_name(&a.codec), n - 1),
                },
                language: a.language.clone(),
                title: a.title.clone(),
                default: a.default,
            })
            .collect(),
        subtitle_tracks: info
            .subtitles
            .iter()
            .map(|s| {
                let image = is_image_subtitle(&s.codec);
                SubtitleTrack {
                    index: s.index,
                    language: s.language.clone(),
                    title: s.title.clone(),
                    forced: s.forced,
                    default: s.default,
                    image,
                    url: (!image).then(|| format!("{base}/subtitles/{}.vtt", s.index)),
                    external: false,
                }
            })
            // External files get negative indexes: -1, -2, … (served as `x0.vtt`, `x1.vtt`, …).
            .chain(external.iter().enumerate().map(|(n, e)| SubtitleTrack {
                index: -(n as i64) - 1,
                language: e.language.clone(),
                title: e.path.file_name().map(|n| n.to_string_lossy().into_owned()),
                forced: e.forced,
                default: false,
                image: false,
                url: Some(format!("{base}/subtitles/x{n}.vtt")),
                external: true,
            }))
            .collect(),
    }
}

/// The torrent and file of a loopback stream URL (`http://127.0.0.1:…/{secret}/{hash}/{file}`).
/// A file as it is, with byte ranges: on disk, on a network share, or a torrent being streamed.
pub(crate) async fn serve_original(
    state: &AppState,
    input: &Path,
    request: Request,
) -> Result<Response, ApiError> {
    // A torrent being streamed: read it through the engine (see acquire::streaming).
    if let Some((hash, file)) = torrent_input(input) {
        let stream = state
            .torrents
            .open_stream(&hash, file)
            .await
            .map_err(|_| ApiError::NotFound)?;
        return Ok(crate::acquire::streaming::respond(stream, request.headers()).await);
    }
    let path = input.to_string_lossy();
    if crate::share::is_share(&path) {
        return Ok(crate::share::loopback::respond(&state.shares, &path, request.headers()).await);
    }
    match ServeFile::new(input).oneshot(request).await {
        Ok(response) => Ok(response.into_response()),
        Err(never) => match never {},
    }
}

fn torrent_input(input: &std::path::Path) -> Option<(String, usize)> {
    let url = input.to_str()?.strip_prefix("http://127.0.0.1:")?;
    let mut parts = url.rsplit('/');
    let file = parts.next()?.parse().ok()?;
    let hash = parts.next()?.to_owned();
    Some((hash, file))
}

fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('.')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

/// A growing (EVENT) playlist looks live to Apple's player, which then starts near its end and
/// counts time from there; `EXT-X-START` at 0 makes every player start where the session starts.
/// A song's playlist, every segment listed before they're all written: FFmpeg's header, then
/// `SEGMENT_SECONDS` segments for `length` and the end. FFmpeg cuts a song at each whole step, so
/// the times listed stay within a frame of the real ones; a last sliver under 50 ms isn't listed.
fn whole_song(index: &str, length: f64) -> String {
    let step = f64::from(crate::playback::command::SEGMENT_SECONDS);
    if index.contains("#EXT-X-ENDLIST") {
        return index.to_owned();
    }
    let header: String = index
        .lines()
        .take_while(|line| !line.starts_with("#EXTINF"))
        .map(|line| {
            if line.starts_with("#EXT-X-PLAYLIST-TYPE") {
                "#EXT-X-PLAYLIST-TYPE:VOD\n".to_owned()
            } else {
                format!("{line}\n")
            }
        })
        .collect();
    let count = ((length - 0.05) / step).ceil().max(1.0) as usize;
    let mut playlist = header;
    for n in 0..count {
        let seconds = if n + 1 == count {
            length - step * n as f64
        } else {
            step
        };
        playlist.push_str(&format!("#EXTINF:{seconds:.6},\nseg{n:05}.m4s\n"));
    }
    playlist.push_str("#EXT-X-ENDLIST\n");
    playlist
}

fn start_at_beginning(playlist: &str) -> String {
    if !playlist.contains("#EXT-X-PLAYLIST-TYPE:EVENT") || playlist.contains("#EXT-X-START") {
        return playlist.to_owned();
    }
    playlist.replacen(
        "#EXTM3U\n",
        "#EXTM3U\n#EXT-X-START:TIME-OFFSET=0,PRECISE=YES\n",
        1,
    )
}

/// FFmpeg writes FLAC as `flac` in a playlist's `CODECS` attribute, but the registered
/// MP4 codec name is `fLaC`. Apple's HLS player (Safari, WKWebView, AVPlayer) rejects
/// the variant otherwise ("Media failed to decode"); hls.js accepts both.
fn registered_codecs(playlist: &str) -> String {
    playlist
        .lines()
        .map(|line| match line.split_once("CODECS=\"") {
            Some((head, rest)) => match rest.split_once('"') {
                Some((codecs, tail)) => {
                    let codecs: Vec<&str> = codecs
                        .split(',')
                        .map(|c| if c == "flac" { "fLaC" } else { c })
                        .collect();
                    format!("{head}CODECS=\"{}\"{tail}", codecs.join(","))
                }
                None => line.to_owned(),
            },
            None => line.to_owned(),
        })
        .collect::<Vec<_>>()
        .join("\n")
        + if playlist.ends_with('\n') { "\n" } else { "" }
}

/// A playback session's file: `file` (direct play), `master.m3u8`, `index.m3u8`, `init.mp4`, a
/// segment, or `poster.jpg` (its title's poster, for casting devices).
#[utoipa::path(
    get,
    path = "/playback/{session}/{name}",
    tag = "playback",
    security(()),
    params(("session" = String, Path, description = "Session id (authorizes the request)"), ("name" = String, Path, description = "File name")),
    responses(
        (status = 200, description = "Playlist, segment or media file"),
        (status = 404, body = crate::error::Problem),
        (status = 503, description = "Still preparing, or the conversion failed", body = crate::error::Problem),
    )
)]
pub async fn session_file(
    State(state): State<AppState>,
    ApiPath((id, name)): ApiPath<(String, String)>,
    request: Request,
) -> Result<Response, ApiError> {
    let session = state.transcoder.get(&id).ok_or(ApiError::NotFound)?;
    if name == "poster.jpg" {
        // For casting devices, which have no sign-in: the session authorizes its title's poster
        // (a song without its own, its album's cover).
        let item: i64 = sqlx::query_scalar(
            "SELECT CASE WHEN i.kind = 'track' AND i.parent_id IS NOT NULL
                 AND coalesce(i.local_poster, i.poster, i.poster_remote) IS NULL
                 THEN i.parent_id ELSE i.id END
             FROM media_files f JOIN items i ON i.id = f.item_id WHERE f.id = ?",
        )
        .bind(session.file_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError::NotFound)?;
        let (bytes, content_type) =
            crate::api::items::image_file(&state, item, "poster", Some(640), false)
                .await?
                .ok_or(ApiError::NotFound)?;
        return Ok(([(header::CONTENT_TYPE, content_type)], bytes).into_response());
    }
    if let Some(format) = session.stream_format().filter(|f| f.name == name) {
        return Ok(progressive_stream(&state, session, &request, format.mime));
    }
    // `file.flac` and the like: some speakers go by the name's extension.
    if name == "file" || name.starts_with("file.") {
        let response = serve_original(&state, &session.input, request).await?;
        // Gone since it was known (playback starts without checking): its library looks again.
        if response.status() == StatusCode::NOT_FOUND
            && let Some(library) =
                sqlx::query_scalar::<_, i64>("SELECT library_id FROM media_files WHERE id = ?")
                    .bind(session.file_id)
                    .fetch_optional(&state.db)
                    .await?
        {
            state.scanner.request(library);
        }
        return Ok(response);
    }
    let dir = session.dir.clone().ok_or(ApiError::NotFound)?;
    if !valid_name(&name) {
        return Err(ApiError::NotFound);
    }

    // A song's playlist, whole from its first segment: Apple's player starts a growing one only
    // once it's complete, so a slow conversion (a busy server, a file on a share) kept it waiting.
    if name == "index.m3u8"
        && let Some(&length) = session.song_length.get()
    {
        first_segment(&session).await;
        let index = tokio::fs::read_to_string(dir.join("index.m3u8"))
            .await
            .map_err(|_| ApiError::NotFound)?;
        if let Some(failure) = session.failed() {
            tracing::warn!(session = id, failure, "conversion failed");
            return Err(ApiError::Rejected(
                StatusCode::SERVICE_UNAVAILABLE,
                "The server couldn’t convert this file.".into(),
            ));
        }
        return Ok((
            [
                (header::CONTENT_TYPE, "application/vnd.apple.mpegurl"),
                (header::CACHE_CONTROL, "no-store"),
            ],
            whole_song(&index, length),
        )
            .into_response());
    }

    if name.ends_with(".m3u8") {
        // The first request waits until FFmpeg has written a few segments (or the whole file):
        // a growing playlist with fewer than three looks too short to Apple's player, which then
        // waits a whole reload (up to 10 s) before starting. Not past `FEWER_SEGMENTS_AFTER` once
        // there's one: tvOS's player never starts a playlist that took that long to come.
        let deadline = tokio::time::Instant::now() + FIRST_SEGMENT_WAIT;
        let whole_by = tokio::time::Instant::now() + SONG_WHOLE_WAIT;
        let fewer_by = tokio::time::Instant::now() + FEWER_SEGMENTS_AFTER;
        let asked = tokio::time::Instant::now();
        loop {
            let index = tokio::fs::read_to_string(dir.join("index.m3u8"))
                .await
                .unwrap_or_default();
            let master = tokio::fs::read_to_string(dir.join("master.m3u8"))
                .await
                .unwrap_or_default();
            let done = index.contains("#EXT-X-ENDLIST");
            let segments = index.matches("#EXTINF").count();
            let enough = segments >= MIN_SEGMENTS
                || done
                || (segments > 0 && tokio::time::Instant::now() > fewer_by);
            // A song converts in a second or two: served whole, Apple's player sees a finished
            // song and starts it at 0 (a growing one looks live and is joined near its end).
            let song = !master.contains("RESOLUTION=");
            let whole = done || !song || tokio::time::Instant::now() > whole_by;
            if enough && !master.is_empty() && whole {
                // How long a player waited for its stream: a slow start's first clue.
                let waited = asked.elapsed().as_millis();
                if waited > 500 {
                    tracing::info!(
                        session = id,
                        name,
                        waited_ms = waited as u64,
                        segments,
                        done,
                        "playlist waited for the conversion"
                    );
                }
                break;
            }
            if let Some(failure) = session.failed() {
                tracing::warn!(session = id, failure, "conversion failed");
                return Err(ApiError::Rejected(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "The server couldn’t convert this file.".into(),
                ));
            }
            if tokio::time::Instant::now() > deadline {
                return Err(ApiError::Rejected(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "The file is still being prepared. Try again.".into(),
                ));
            }
            tokio::time::sleep(Duration::from_millis(150)).await;
        }
        let text = tokio::fs::read_to_string(dir.join(&name))
            .await
            .map_err(|_| ApiError::NotFound)?;
        let text = registered_codecs(&text);
        let text = if name == "index.m3u8" {
            // The file went away halfway: its end isn't the film's. Left open, the player plays
            // what's there, then asks for a new stream where it stopped.
            let text = if session.cut.load(std::sync::atomic::Ordering::Relaxed) {
                text.replace("#EXT-X-ENDLIST\n", "")
            } else {
                text
            };
            start_at_beginning(&text)
        } else {
            text
        };
        return Ok((
            [
                (header::CONTENT_TYPE, "application/vnd.apple.mpegurl"),
                (header::CACHE_CONTROL, "no-store"),
            ],
            text,
        )
            .into_response());
    }

    let path = dir.join(&name);
    // A song's segment its whole playlist lists before FFmpeg wrote it: it comes as it's written.
    // shortcut: waits up to `FIRST_SEGMENT_WAIT`; a far seek on a slow server can outlast it (a 503, then the player retries).
    if session.song_length.get().is_some() {
        let deadline = tokio::time::Instant::now() + FIRST_SEGMENT_WAIT;
        while !tokio::fs::try_exists(&path).await.unwrap_or(false)
            && session.running()
            && tokio::time::Instant::now() < deadline
        {
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    }
    if !tokio::fs::try_exists(&path).await.unwrap_or(false) {
        return Err(ApiError::NotFound);
    }
    match ServeFile::new(&path).oneshot(request).await {
        Ok(response) => {
            let mut response = response.into_response();
            if name.ends_with(".m4s") {
                response.headers_mut().insert(
                    header::CONTENT_TYPE,
                    "video/iso.segment".parse().expect("static header"),
                );
            }
            Ok(response)
        }
        Err(never) => match never {},
    }
}

/// Where a subtitle track's text is.
enum TrackText {
    /// A file next to the video, or downloaded.
    External(PathBuf),
    /// A stream of the video.
    Embedded(i64),
}

/// A session's subtitle track `name` (`x<n>`: the n-th external file, in the order the session
/// listed them; else an embedded stream): its stored timing's key, and where its text is.
async fn find_track(
    state: &AppState,
    session: &Session,
    name: &str,
) -> Result<(String, TrackText), ApiError> {
    let name = name.strip_suffix(".vtt").unwrap_or(name);
    if session.file_id <= 0 {
        return Err(ApiError::NotFound);
    }
    if let Some(n) = name.strip_prefix('x') {
        let n: usize = n.parse().map_err(|_| ApiError::NotFound)?;
        let external = crate::subtitles::external(
            &state.db,
            &crate::share::Blocking::new(&state.shares),
            session.file_id,
            session.source(),
        )
        .await?;
        let file = external.into_iter().nth(n).ok_or(ApiError::NotFound)?;
        return Ok((
            crate::subtitles::timing::external_key(&file),
            TrackText::External(file.path),
        ));
    }
    let stream: i64 = name.parse().map_err(|_| ApiError::NotFound)?;
    Ok((
        crate::subtitles::timing::embedded_key(stream),
        TrackText::Embedded(stream),
    ))
}

/// The key a track's timing is stored under: known at once, without reading its text (an embedded
/// track's takes the whole file).
pub(crate) async fn subtitle_key(
    state: &AppState,
    session: &Session,
    name: &str,
) -> Result<String, ApiError> {
    let (key, text) = find_track(state, session, name).await?;
    if let TrackText::Embedded(stream) = text {
        let file = crate::api::files::load(state, session.file_id).await?;
        let info = media_info(state, session.file_id, &file).await?;
        if !info.subtitles.iter().any(|s| s.index == stream) {
            return Err(ApiError::NotFound);
        }
    }
    Ok(key)
}

/// A session's subtitle track: its stored timing's key, and its cues as the file has them.
pub(crate) async fn subtitle_track(
    state: &AppState,
    session: &Session,
    name: &str,
) -> Result<(String, String), ApiError> {
    let (key, text) = find_track(state, session, name).await?;
    let vtt = match text {
        TrackText::External(path) => {
            let vtt = extract(state, &path, 0.0, None, 0).await?;
            String::from_utf8_lossy(&vtt).into_owned()
        }
        TrackText::Embedded(stream) => {
            embedded_track(state, session.file_id, session.source(), stream).await?
        }
    };
    Ok((key, vtt))
}

/// Seconds of an embedded track served first, while the whole of it is still being read.
const SUBTITLE_PART: f64 = 180.0;
/// How long those may take: past it, the whole track is waited for.
const SUBTITLE_PART_WAIT: Duration = Duration::from_secs(10);
/// Says a track's answer holds only the cues around `at`: the whole is asked for next.
pub const PARTIAL: &str = "x-lithium-partial";

#[derive(Debug, Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in = Query)]
pub struct SubtitleQuery {
    /// Position in the file (seconds). A track not read yet then answers at once with the cues of
    /// the next minutes, and the header `x-lithium-partial: 1`: ask again without it for them all.
    pub at: Option<f64>,
}

/// The cues of `stream` around `at` when the whole track isn't read yet (its reading starts now,
/// or goes on), timed from the start of the file; `None` when it's there, or this takes too long.
async fn first_cues(state: &AppState, session: &Session, stream: i64, at: f64) -> Option<String> {
    let input = session.source();
    let key = track_cache_key(state, session.file_id, stream).await.ok()?;
    match kept_vtt(state, key, input, stream) {
        KeptVtt::Pending => {}
        KeptVtt::Ready(_) | KeptVtt::Failed => return None,
    }
    // A few seconds before: a cue already on screen shows too.
    let from = (at - 10.0).max(0.0);
    let part = extract(state, input, from, Some(SUBTITLE_PART), stream);
    let vtt = tokio::time::timeout(SUBTITLE_PART_WAIT, part)
        .await
        .ok()?
        .ok()?;
    Some(command::shift_vtt(
        &String::from_utf8_lossy(&vtt),
        0.0,
        from,
        1.0,
    ))
}

/// A text subtitle track as WebVTT, timed for the session's start.
#[utoipa::path(
    get,
    path = "/playback/{session}/subtitles/{name}",
    tag = "playback",
    security(()),
    params(("session" = String, Path, description = "Session id"), ("name" = String, Path, description = "`<stream index>.vtt`"), SubtitleQuery),
    responses((status = 200, description = "WebVTT", content_type = "text/vtt"), (status = 404, body = crate::error::Problem))
)]
pub async fn subtitles(
    State(state): State<AppState>,
    ApiPath((id, name)): ApiPath<(String, String)>,
    Query(query): Query<SubtitleQuery>,
) -> Result<Response, ApiError> {
    let session = state.transcoder.get(&id).ok_or(ApiError::NotFound)?;
    let name = name.strip_suffix(".vtt").ok_or(ApiError::NotFound)?;
    // A download's session (no library file) has no stored timing: its tracks come as they are.
    if session.file_id <= 0 {
        let stream: i64 = name.parse().map_err(|_| ApiError::NotFound)?;
        let vtt = extract(&state, &session.input, session.start, None, stream).await?;
        return Ok(([(header::CONTENT_TYPE, "text/vtt; charset=utf-8")], vtt).into_response());
    }
    let embedded = name.parse::<i64>().ok();
    let at = query.at.filter(|at| at.is_finite() && *at >= 0.0);
    let part = match (embedded, at) {
        (Some(stream), Some(at)) => first_cues(&state, &session, stream, at).await,
        _ => None,
    };
    let partial = part.is_some();
    let (track, whole) = match (part, embedded) {
        (Some(part), Some(stream)) => (crate::subtitles::timing::embedded_key(stream), part),
        _ => subtitle_track(&state, &session, name).await?,
    };
    if let (false, Some(stream)) = (partial, embedded) {
        next_episode_track(&state, session.file_id, stream);
    }
    let timing = crate::subtitles::timing::get(&state.db, session.file_id, &track).await?;
    let (offset, speed) = timing.map_or((0.0, 1.0), |t| (t.offset_ms as f64 / 1000.0, t.speed));
    let vtt = command::shift_vtt(&whole, session.start, offset, speed).into_bytes();
    let mut response = ([(header::CONTENT_TYPE, "text/vtt; charset=utf-8")], vtt).into_response();
    if partial {
        let headers = response.headers_mut();
        headers.insert(PARTIAL, header::HeaderValue::from_static("1"));
        headers.insert(
            header::CACHE_CONTROL,
            header::HeaderValue::from_static("no-store"),
        );
    }
    Ok(response)
}

/// Reads the same track (language, forced or not) of the next episode in the background, so its
/// subtitles are there when it starts.
fn next_episode_track(state: &AppState, file_id: i64, stream: i64) {
    let state = state.clone();
    tokio::spawn(async move {
        if let Err(e) = read_next_track(&state, file_id, stream).await {
            tracing::debug!(file_id, error = ?e, "the next episode's subtitles weren't read ahead");
        }
    });
}

async fn read_next_track(state: &AppState, file_id: i64, stream: i64) -> Result<(), ApiError> {
    let next: Option<i64> = sqlx::query_scalar(
        "SELECT f.id FROM media_files playing
         JOIN items e ON e.id = playing.item_id AND e.kind = 'episode'
         JOIN items n ON n.parent_id = e.parent_id AND n.kind = 'episode'
              AND n.index_number = e.index_number + 1
         JOIN media_files f ON f.item_id = n.id
         WHERE playing.id = ? ORDER BY f.id LIMIT 1",
    )
    .bind(file_id)
    .fetch_optional(&state.db)
    .await?;
    let Some(next) = next else { return Ok(()) };
    let playing = crate::api::files::load(state, file_id).await?;
    let playing = media_info(state, file_id, &playing).await?;
    let Some(chosen) = playing.subtitles.iter().find(|s| s.index == stream) else {
        return Ok(());
    };
    let file = crate::api::files::load(state, next).await?;
    let info = media_info(state, next, &file).await?;
    let same = |s: &&crate::media::SubtitleStream| {
        !is_image_subtitle(&s.codec) && s.language == chosen.language && s.forced == chosen.forced
    };
    // Several in that language (one for the hard of hearing): the one of the same name.
    let track = info
        .subtitles
        .iter()
        .filter(same)
        .find(|s| s.title == chosen.title)
        .or_else(|| info.subtitles.iter().find(same));
    if let Some(track) = track {
        let key = track_cache_key(state, next, track.index).await?;
        kept_vtt(state, key, &file.path, track.index);
    }
    Ok(())
}

/// How long a subtitle request waits for FFmpeg.
const SUBTITLE_WAIT: Duration = Duration::from_secs(120);

/// Runs FFmpeg for a WebVTT track from `start` s (`length` s of it at most); tied to the request.
async fn extract(
    state: &AppState,
    input: &Path,
    start: f64,
    length: Option<f64>,
    stream: i64,
) -> Result<Vec<u8>, ApiError> {
    let run = tokio::process::Command::new(&state.transcoder.ffmpeg)
        .args(command::webvtt_args(
            Path::new(&state.shares.input(&input.to_string_lossy())),
            start,
            length,
            stream,
        ))
        .kill_on_drop(true)
        .output();
    let output = tokio::time::timeout(SUBTITLE_WAIT, run)
        .await
        .map_err(|_| too_slow())?
        .map_err(|e| ApiError::Internal(e.into()))?;
    if !output.status.success() {
        tracing::warn!(stream, error = %String::from_utf8_lossy(&output.stderr), "subtitle extraction failed");
        return Err(not_text());
    }
    Ok(output.stdout)
}

fn too_slow() -> ApiError {
    ApiError::Rejected(
        StatusCode::SERVICE_UNAVAILABLE,
        "Subtitles took too long to prepare.".into(),
    )
}

fn not_text() -> ApiError {
    ApiError::Rejected(
        StatusCode::UNPROCESSABLE_ENTITY,
        "These subtitles can’t be shown as text.".into(),
    )
}

/// One extraction at a time per track; later requests wait for it and read the cache.
static EXTRACTING: LazyLock<std::sync::Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>> =
    LazyLock::new(Default::default);

/// An embedded track's name in the cache, after the file as it is now: `sweep_subtitle_cache`
/// drops it once the file changes or goes.
async fn track_cache_key(state: &AppState, file_id: i64, stream: i64) -> Result<String, ApiError> {
    let (size, modified): (i64, i64) =
        sqlx::query_as("SELECT size, modified_at FROM media_files WHERE id = ?")
            .bind(file_id)
            .fetch_optional(&state.db)
            .await?
            .ok_or(ApiError::NotFound)?;
    Ok(format!("{file_id}-{size}-{modified}-{stream}"))
}

/// A library file's embedded text track as WebVTT from the file's start. Embedded tracks are
/// spread through the whole file, so FFmpeg reads all of it: done once, then kept on disk.
/// The extraction carries on when the request gives up, so a slow disk still finishes it.
async fn embedded_track(
    state: &AppState,
    file_id: i64,
    input: &Path,
    stream: i64,
) -> Result<String, ApiError> {
    let key = track_cache_key(state, file_id, stream).await?;
    let input = PathBuf::from(state.shares.input(&input.to_string_lossy()));
    let job = tokio::spawn(cached_vtt(
        state.transcoder.ffmpeg.clone(),
        subtitle_cache(state),
        key,
        input,
        stream,
    ));
    let path = tokio::time::timeout(SUBTITLE_WAIT, job)
        .await
        .map_err(|_| too_slow())?
        .map_err(|e| ApiError::Internal(e.into()))??;
    tokio::fs::read_to_string(&path)
        .await
        .map_err(|e| ApiError::Internal(e.into()))
}

fn subtitle_cache(state: &AppState) -> PathBuf {
    state.data_dir.join("subtitles-cache")
}

/// Deletes the cached text tracks of files that are gone, or changed since (their size or
/// modification time no longer match the name `{file_id}-{size}-{modified}-…`). Returns how many.
pub async fn sweep_subtitle_cache(state: &AppState) -> anyhow::Result<usize> {
    let dir = subtitle_cache(state);
    let mut entries = match tokio::fs::read_dir(&dir).await {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(0),
        Err(e) => return Err(e.into()),
    };
    let files: std::collections::HashMap<i64, (i64, i64)> =
        sqlx::query_as::<_, (i64, i64, i64)>("SELECT id, size, modified_at FROM media_files")
            .fetch_all(&state.db)
            .await?
            .into_iter()
            .map(|(id, size, modified)| (id, (size, modified)))
            .collect();
    let mut removed = 0;
    while let Some(entry) = entries.next_entry().await? {
        let name = entry.file_name();
        let mut parts = name
            .to_string_lossy()
            .splitn(4, '-')
            .map(str::parse::<i64>)
            .collect::<Vec<_>>()
            .into_iter();
        // Only names this cache writes; anything else is left alone.
        let (Some(Ok(id)), Some(Ok(size)), Some(Ok(modified))) =
            (parts.next(), parts.next(), parts.next())
        else {
            continue;
        };
        if files.get(&id) != Some(&(size, modified)) {
            tokio::fs::remove_file(entry.path()).await?;
            removed += 1;
        }
    }
    Ok(removed)
}

/// A text track kept offline as WebVTT (the cache streaming uses; `key` names it uniquely): its
/// file when ready, else `Pending` while it's extracted (started once, in the background), or
/// `Failed` when it can't be text.
pub(crate) enum KeptVtt {
    Ready(PathBuf),
    Pending,
    Failed,
}

pub(crate) fn kept_vtt(state: &AppState, key: String, input: &Path, stream: i64) -> KeptVtt {
    let dir = subtitle_cache(state);
    let path = dir.join(format!("{key}.vtt"));
    if path.exists() {
        return KeptVtt::Ready(path);
    }
    if dir.join(format!("{key}.failed")).exists() {
        return KeptVtt::Failed;
    }
    let input = PathBuf::from(state.shares.input(&input.to_string_lossy()));
    tokio::spawn(cached_vtt(
        state.transcoder.ffmpeg.clone(),
        dir,
        key,
        input,
        stream,
    ));
    KeptVtt::Pending
}

/// Extracts track `stream` of `input` as WebVTT into `dir/<key>.vtt`, once (later callers wait for
/// it and read the cache); a track that isn't text leaves `<key>.failed`.
async fn cached_vtt(
    ffmpeg: PathBuf,
    dir: PathBuf,
    key: String,
    input: PathBuf,
    stream: i64,
) -> Result<PathBuf, ApiError> {
    let path = dir.join(format!("{key}.vtt"));
    let lock = {
        let mut extracting = EXTRACTING.lock().unwrap_or_else(|e| e.into_inner());
        extracting.retain(|_, lock| Arc::strong_count(lock) > 1);
        Arc::clone(extracting.entry(key.clone()).or_default())
    };
    let _one = lock.lock().await;
    if path.exists() {
        return Ok(path);
    }
    let output = tokio::process::Command::new(&ffmpeg)
        .args(command::webvtt_args(&input, 0.0, None, stream))
        .kill_on_drop(true)
        .output()
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(anyhow::Error::from)?;
    if !output.status.success() {
        tracing::warn!(stream, error = %String::from_utf8_lossy(&output.stderr), "subtitle extraction failed");
        let _ = tokio::fs::write(dir.join(format!("{key}.failed")), b"").await;
        return Err(not_text());
    }
    let tmp = path.with_extension("tmp");
    tokio::fs::write(&tmp, &output.stdout)
        .await
        .map_err(anyhow::Error::from)?;
    tokio::fs::rename(&tmp, &path)
        .await
        .map_err(anyhow::Error::from)?;
    Ok(path)
}

/// Stops a playback session.
#[utoipa::path(
    delete,
    path = "/playback/{session}",
    operation_id = "stop_playback",
    tag = "playback",
    security(()),
    params(("session" = String, Path, description = "Session id")),
    responses((status = 204, description = "Stopped"), (status = 404, body = crate::error::Problem))
)]
pub async fn stop(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<String>,
) -> Result<StatusCode, ApiError> {
    if state.transcoder.stop(&id) || crate::linked::stop(&state, &id).await {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError::NotFound)
    }
}

/// Why a player waited for data.
#[derive(Debug, Clone, Copy, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum WaitKind {
    /// Before the first picture.
    Start,
    /// After moving to another position.
    Seek,
    /// While playing: it ran out of data.
    Stall,
}

/// One wait a player had, reported once it plays again (or reopened the stream).
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct WaitReport {
    pub kind: WaitKind,
    /// How long it waited.
    pub waited_ms: u64,
    /// Position in the file when it began (seconds).
    pub position: f64,
    /// Seconds loaded past the position when it began.
    pub ahead: f64,
    /// Seconds the device's read-ahead cache held past the position, if it has one.
    #[serde(default)]
    pub held: Option<f64>,
    /// The player gave up waiting and opened the stream again.
    #[serde(default)]
    pub reopened: bool,
    /// Files the device's cache failed to give the player since the stream opened.
    #[serde(default)]
    pub cache_failed: Option<u64>,
    /// How long before the report the player last asked that cache for a file.
    #[serde(default)]
    pub cache_idle_ms: Option<u64>,
}

/// A wait longer than a day is a clock gone wrong, not a wait.
const MAX_WAIT_MS: u64 = 24 * 60 * 60 * 1000;

/// A player says it had to wait for data: logged for the Logs page and issue reports, a stall as a
/// warning, a start or seek as an info line, with the session's file, person and method and the
/// address the device reached the server by. Authorized by the session id, like its stream.
#[utoipa::path(
    post,
    path = "/playback/{session}/waits",
    operation_id = "report_playback_wait",
    tag = "playback",
    security(()),
    params(("session" = String, Path, description = "Session id (authorizes the request)")),
    request_body = WaitReport,
    responses((status = 204, description = "Logged"), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem))
)]
pub async fn report_wait(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<String>,
    headers: axum::http::HeaderMap,
    ApiJson(report): ApiJson<WaitReport>,
) -> Result<StatusCode, ApiError> {
    let finite = |v: f64| v.is_finite() && v >= 0.0;
    if report.waited_ms > MAX_WAIT_MS
        || !finite(report.position)
        || !finite(report.ahead)
        || report.held.is_some_and(|h| !finite(h))
    {
        return Err(ApiError::Rejected(
            StatusCode::BAD_REQUEST,
            "Times and positions must be positive and finite.".into(),
        ));
    }
    let Some(session) = state.transcoder.get(&id) else {
        lost_wait(&id, &report);
        return Err(ApiError::NotFound);
    };
    let host = headers
        .get(header::HOST)
        .and_then(|h| h.to_str().ok())
        .unwrap_or("");
    let file = session
        .input
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let held = report.held.map(|h| format!("{h:.0}")).unwrap_or_default();
    macro_rules! wait_line {
        ($level:ident, $message:literal) => {
            tracing::$level!(
                target: "lithium_server::playback",
                session = %id,
                kind = ?report.kind,
                waited_ms = report.waited_ms,
                position = format!("{:.0}", report.position),
                ahead = format!("{:.0}", report.ahead),
                held,
                reopened = report.reopened,
                cache_failed = report.cache_failed,
                cache_idle_ms = report.cache_idle_ms,
                method = ?session.method,
                file_id = session.file_id,
                file,
                user_id = session.user_id,
                device = session.device,
                host,
                $message
            )
        };
    }
    match report.kind {
        WaitKind::Stall => wait_line!(warn, "playback stalled"),
        WaitKind::Start | WaitKind::Seek => wait_line!(info, "playback waited"),
    }
    session.touch();
    Ok(StatusCode::NO_CONTENT)
}

/// A wait on a stream this server no longer has (it restarted, or the session ended): the very
/// waits worth knowing about. Anyone can send one, so it logs numbers only, a line a second at most.
fn lost_wait(id: &str, report: &WaitReport) {
    static LAST: std::sync::Mutex<Option<std::time::Instant>> = std::sync::Mutex::new(None);
    if uuid::Uuid::try_parse(id).is_err() {
        return;
    }
    {
        let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
        if last.is_some_and(|at| at.elapsed() < Duration::from_secs(1)) {
            return;
        }
        *last = Some(std::time::Instant::now());
    }
    tracing::warn!(
        target: "lithium_server::playback",
        session = %id,
        kind = ?report.kind,
        waited_ms = report.waited_ms,
        position = format!("{:.0}", report.position),
        ahead = format!("{:.0}", report.ahead),
        held = report.held.map(|h| format!("{h:.0}")).unwrap_or_default(),
        reopened = report.reopened,
        "playback waited on a stream that was gone"
    );
}

#[derive(Debug, Serialize, ToSchema)]
pub struct TranscodingStatus {
    pub encoders: Encoders,
    pub sessions: Vec<SessionInfo>,
}

/// Video encoders in use and active playback sessions (admins).
#[utoipa::path(get, path = "/system/transcoding", operation_id = "transcoding_status", tag = "playback", responses((status = 200, body = TranscodingStatus), (status = 403, body = crate::error::Problem)))]
pub async fn status(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<TranscodingStatus>, ApiError> {
    Ok(Json(TranscodingStatus {
        encoders: state.transcoder.encoders().await.clone(),
        sessions: state.transcoder.active(),
    }))
}

/// DLNA's description of the TS stream: streamed, no seeking by bytes or time.
const TS_FEATURES: &str =
    "DLNA.ORG_OP=00;DLNA.ORG_CI=1;DLNA.ORG_FLAGS=01700000000000000000000000000000";

/// A progressive session's one stream (MPEG-TS, or FLAC or MP3 for music), straight from FFmpeg,
/// for as long as the device reads it (which keeps the session alive). A device that reconnects
/// restarts it.
fn progressive_stream(
    state: &AppState,
    session: Arc<Session>,
    request: &Request,
    mime: &'static str,
) -> Response {
    use futures_util::StreamExt;
    let headers = [
        (header::CONTENT_TYPE, mime),
        (header::ACCEPT_RANGES, "none"),
        (
            header::HeaderName::from_static("transfermode.dlna.org"),
            "Streaming",
        ),
        (
            header::HeaderName::from_static("contentfeatures.dlna.org"),
            TS_FEATURES,
        ),
    ];
    // TVs often ask HEAD first: no conversion for that.
    if request.method() == axum::http::Method::HEAD {
        return headers.into_response();
    }
    let stdout = match session.open_stream(&state.transcoder.ffmpeg) {
        Ok(stdout) => stdout,
        Err(e) => return starting(e).into_response(),
    };
    let body = tokio_util::io::ReaderStream::new(stdout).map(move |chunk| {
        session.touch();
        chunk
    });
    (headers, axum::body::Body::from_stream(body)).into_response()
}

#[cfg(test)]
mod tests {
    use super::registered_codecs;

    #[test]
    fn flac_gets_its_registered_codec_name() {
        let master = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=1920x798,CODECS=\"avc1.640029,flac\"\nindex.m3u8\n";
        assert_eq!(
            registered_codecs(master),
            "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=1920x798,CODECS=\"avc1.640029,fLaC\"\nindex.m3u8\n"
        );
    }

    #[test]
    fn growing_playlists_start_at_the_beginning() {
        let event = "#EXTM3U\n#EXT-X-PLAYLIST-TYPE:EVENT\n#EXTINF:4.0,\nseg00000.m4s\n";
        assert_eq!(
            super::start_at_beginning(event),
            "#EXTM3U\n#EXT-X-START:TIME-OFFSET=0,PRECISE=YES\n#EXT-X-PLAYLIST-TYPE:EVENT\n#EXTINF:4.0,\nseg00000.m4s\n"
        );
        let vod = "#EXTM3U\n#EXT-X-PLAYLIST-TYPE:VOD\n";
        assert_eq!(super::start_at_beginning(vod), vod);
    }

    #[test]
    fn a_song_converting_is_listed_whole_from_its_first_segment() {
        let event = "#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:4\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-PLAYLIST-TYPE:EVENT\n#EXT-X-MAP:URI=\"init.mp4\"\n#EXTINF:4.010667,\nseg00000.m4s\n";
        let whole = super::whole_song(event, 10.5);
        assert_eq!(
            whole,
            "#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:4\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXT-X-MAP:URI=\"init.mp4\"\n\
             #EXTINF:4.000000,\nseg00000.m4s\n#EXTINF:4.000000,\nseg00001.m4s\n#EXTINF:2.500000,\nseg00002.m4s\n#EXT-X-ENDLIST\n"
        );
        // A whole number of steps (plus the encoder's sliver) lists no empty last segment.
        assert_eq!(super::whole_song(event, 8.02).matches("#EXTINF").count(), 2);
        // Done converting: FFmpeg's own playlist, exact.
        let done = "#EXTM3U\n#EXTINF:4.01,\nseg00000.m4s\n#EXT-X-ENDLIST\n";
        assert_eq!(super::whole_song(done, 4.0), done);
    }

    #[test]
    fn other_playlists_are_unchanged() {
        let master =
            "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,CODECS=\"hvc1.2.4.L150,mp4a.40.2\"\nindex.m3u8";
        assert_eq!(registered_codecs(master), master);
        let index = "#EXTM3U\n#EXT-X-MAP:URI=\"init.mp4\"\n#EXTINF:4.0,\nseg00000.m4s\n";
        assert_eq!(registered_codecs(index), index);
    }
}
