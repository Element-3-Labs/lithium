//! Casting to a DLNA renderer: the server plays the title on the TV (or a queue of music on a
//! speaker) for the caster, follows it (position every second, progress for the caster,
//! `cast.state` to the caster's device), moves through the queue, and applies the remote's commands.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::json;
use tracing::{info, warn};

use crate::AppState;
use crate::api::cast::{CastControl, CastQueue, CastState, Playing};
use crate::api::stream::PlaybackSession;
use crate::auth::CurrentUser;
use crate::dlna::{self, Renderer};
use crate::error::ApiError;
use crate::library::ItemKind;
use crate::playback::decide::{Capabilities, Method, PlaybackRequest};

/// How often the TV is asked where it is.
const POLL_EVERY: Duration = Duration::from_secs(1);
/// Progress is saved at most this often while playing (and on pause and stop).
const SAVE_EVERY: Duration = Duration::from_secs(10);
/// The cast ends after this many failed polls in a row (the TV was switched off).
const FAILED_POLLS: u32 = 3;
/// A track that stops this close to its end played to the end: the queue moves on.
const END_SLACK: f64 = 5.0;
/// The most tracks a queue sent to a speaker holds.
const QUEUE_LIMIT: usize = 500;

/// Music formats a renderer may declare: the file extension (container), the MIME types it may
/// declare for it, and the codecs it then plays.
const AUDIO: [(&str, &[&str], &[&str]); 6] = [
    ("flac", &["audio/flac", "audio/x-flac"], &["flac"]),
    ("mp3", &["audio/mpeg", "audio/mp3"], &["mp3"]),
    ("m4a", &["audio/mp4", "audio/x-m4a", "audio/m4a"], &["aac"]),
    (
        "wav",
        &["audio/wav", "audio/x-wav", "audio/wave"],
        &["pcm_s16le", "pcm_s24le"],
    ),
    (
        "ogg",
        &["audio/ogg", "application/ogg"],
        &["vorbis", "opus"],
    ),
    ("opus", &["audio/opus", "audio/ogg"], &["opus"]),
];

/// What a renderer plays of music: the formats it declares, as files; others converted to FLAC
/// when it declares FLAC, else MP3 (see `decide`). Stereo.
pub fn music_capabilities(renderer: &Renderer) -> Capabilities {
    let mut containers: Vec<String> = Vec::new();
    let mut audio_codecs: Vec<String> = Vec::new();
    for (container, mimes, codecs) in AUDIO {
        if renderer.declared_mime(mimes).is_some() {
            containers.push(container.into());
            audio_codecs.extend(codecs.iter().map(|c| (*c).to_owned()));
        }
    }
    Capabilities {
        containers,
        audio_codecs,
        max_audio_channels: Some(2),
        ..Capabilities::default()
    }
}

/// The MIME type a renderer declared for a music file's extension.
fn music_mime(renderer: &Renderer, container: &str) -> Option<&'static str> {
    AUDIO
        .iter()
        .filter(|(c, _, _)| *c == container)
        .find_map(|(_, mimes, _)| renderer.declared_mime(mimes))
}

/// What a DLNA TV plays: MP4 or MPEG-TS, H.264, AAC/AC-3/MP3, 5.1; HEVC and 4K only when it
/// declares them.
pub fn capabilities(renderer: &Renderer) -> Capabilities {
    let hevc = renderer.declares("hevc") || renderer.declares("h265");
    let mut video_codecs = vec!["h264".into()];
    if hevc {
        video_codecs.push("hevc".into());
    }
    Capabilities {
        containers: vec!["mp4".into(), "m4v".into(), "mpegts".into()],
        video_codecs,
        audio_codecs: vec!["aac".into(), "ac3".into(), "mp3".into()],
        hls: false,
        hdr: false,
        max_height: Some(if hevc || renderer.declares("2160") {
            2160
        } else {
            1080
        }),
        max_audio_channels: Some(6),
        hls_flac_silent: false,
    }
}

/// The caster's choices, kept to restart the stream (seek in a conversion, tracks).
#[derive(Debug, Clone, Copy)]
struct Choices {
    audio: Option<i64>,
    subtitle: Option<i64>,
}

/// A title of the cast: a track of the queue, or the one video.
#[derive(Debug, Clone)]
pub struct Entry {
    item: i64,
    kind: ItemKind,
    title: String,
    artist: Option<String>,
    album: Option<String>,
}

struct Live {
    /// The entry playing, in the queue.
    index: usize,
    session: PlaybackSession,
    choices: Choices,
    state: Option<CastState>,
}

/// What is cast where, for whom.
pub struct Target {
    renderer: Arc<Renderer>,
    caster: CurrentUser,
    /// The titles to play in order (one for a video).
    queue: Vec<Entry>,
    /// The server's LAN base URL the TV fetches from.
    base: String,
}

/// A title (or a queue of music) playing on a DLNA renderer for its caster.
pub struct DlnaCast {
    target: Target,
    live: Mutex<Live>,
    poller: Mutex<Option<tokio::task::AbortHandle>>,
    /// Held while the renderer is sent another title (the end of a track and Next at once).
    switching: tokio::sync::Mutex<()>,
}

impl std::ops::Deref for DlnaCast {
    type Target = Target;
    fn deref(&self) -> &Target {
        &self.target
    }
}

impl DlnaCast {
    /// The entry playing and its place in the queue.
    fn current(&self) -> (usize, &Entry) {
        let index = self.live.lock().expect("cast lock").index;
        (index, &self.queue[index])
    }
}

/// The casts running on DLNA renderers, by renderer id.
#[derive(Default)]
pub struct DlnaCasts {
    casts: Mutex<HashMap<i64, Arc<DlnaCast>>>,
}

impl DlnaCasts {
    fn get(&self, renderer: i64) -> Option<Arc<DlnaCast>> {
        self.casts
            .lock()
            .expect("casts lock")
            .get(&renderer)
            .cloned()
    }

    /// What plays on `renderer`, for the receivers list.
    pub fn playing(&self, renderer: i64) -> Option<Playing> {
        let cast = self.get(renderer)?;
        let live = cast.live.lock().expect("cast lock");
        let state = live.state.as_ref()?;
        Some(Playing {
            item_id: cast.queue[live.index].item,
            user_id: cast.caster.user.id,
            position: state.position,
            duration: state.duration,
            paused: state.paused,
        })
    }

    /// Whether `user` cast what plays on `renderer`; `None` when nothing does.
    pub fn caster_is(&self, renderer: i64, user: i64) -> Option<bool> {
        self.get(renderer).map(|c| c.caster.user.id == user)
    }
}

fn unavailable(renderer: &Renderer, e: impl std::fmt::Display) -> ApiError {
    ApiError::Rejected(
        axum::http::StatusCode::BAD_GATEWAY,
        format!("{} couldn’t play it: {e}", renderer.name),
    )
}

/// Opens a session for the renderer (as the caster) for entry `index` at `start`, and sets it
/// playing there.
async fn load(
    state: &AppState,
    cast: &Target,
    index: usize,
    start: f64,
    choices: Choices,
) -> Result<PlaybackSession, ApiError> {
    let entry = &cast.queue[index];
    let music = entry.kind == ItemKind::Track;
    // The title page's choice: the first file by path.
    let (file, path): (i64, String) =
        sqlx::query_as("SELECT id, path FROM media_files WHERE item_id = ? ORDER BY path LIMIT 1")
            .bind(entry.item)
            .fetch_optional(&state.db)
            .await?
            .ok_or_else(|| ApiError::BadRequest(format!("{} has no file to play", entry.title)))?;
    let request = PlaybackRequest {
        capabilities: if music {
            music_capabilities(&cast.renderer)
        } else {
            capabilities(&cast.renderer)
        },
        audio_stream: choices.audio,
        subtitle_stream: choices.subtitle,
        start: Some(start),
        lan: true,
        progressive: true,
        ..PlaybackRequest::default()
    };
    let mut session = crate::api::stream::start_file(state, &cast.caster, file, request).await?;
    session.on_lan(&cast.base);
    let direct = session.method == Method::Direct;
    let container = crate::media::container(std::path::Path::new(&path));
    let (url, mime, flags) = if !direct {
        let mime = if session.url.ends_with(".flac") {
            cast.renderer
                .declared_mime(&["audio/flac", "audio/x-flac"])
                .unwrap_or("audio/flac")
        } else if session.url.ends_with(".mp3") {
            "audio/mpeg"
        } else {
            "video/mp2t"
        };
        (session.url.clone(), mime, dlna::STREAMING_FLAGS)
    } else if music {
        // Named with its extension: some speakers go by it.
        (
            format!("{}.{container}", session.url),
            music_mime(&cast.renderer, &container).unwrap_or("audio/mpeg"),
            dlna::FILE_FLAGS,
        )
    } else {
        let ts = ["ts", "m2ts", "mts"].contains(&container.as_str());
        (
            session.url.clone(),
            if ts { "video/mp2t" } else { "video/mp4" },
            dlna::FILE_FLAGS,
        )
    };
    // The session authorizes its title's cover, as it does the stream.
    let cover = format!(
        "{}/api/v1/playback/{}/poster.jpg",
        cast.base, session.session_id
    );
    let metadata = dlna::didl(
        &dlna::Metadata {
            title: &entry.title,
            music,
            artist: entry.artist.as_deref(),
            album: entry.album.as_deref(),
            cover: music.then_some(cover.as_str()),
            duration: session.duration,
        },
        &url,
        mime,
        flags,
    );
    let av = &cast.renderer.av_transport;
    let set = [
        ("InstanceID", "0".to_owned()),
        ("CurrentURI", url.clone()),
        ("CurrentURIMetaData", metadata),
    ];
    let played = async {
        state
            .dlna
            .action(av, "AVTransport", "SetAVTransportURI", &set)
            .await?;
        state
            .dlna
            .action(
                av,
                "AVTransport",
                "Play",
                &[("InstanceID", "0".into()), ("Speed", "1".into())],
            )
            .await
    }
    .await;
    if let Err(e) = played {
        state.transcoder.stop(&session.session_id);
        return Err(unavailable(&cast.renderer, e));
    }
    if direct && start > 0.0 {
        // A file starts at 0: move to the asked position (some TVs only accept it once playing).
        let target = [
            ("InstanceID", "0".into()),
            ("Unit", "REL_TIME".into()),
            ("Target", dlna::time(start)),
        ];
        if let Err(e) = state.dlna.action(av, "AVTransport", "Seek", &target).await {
            warn!(
                error = format!("{e:#}"),
                "DLNA renderer didn't seek to the start"
            );
        }
    }
    Ok(session)
}

/// What to play: the queue of tracks (the ones the caster may see, in order) and where `item`
/// is in it; a track alone; or the one video.
pub(crate) async fn queue_of(
    state: &AppState,
    current: &CurrentUser,
    item: &crate::api::items::Item,
    queue: Option<&CastQueue>,
) -> Result<(Vec<Entry>, usize), ApiError> {
    if item.kind != ItemKind::Track {
        if queue.is_some() {
            return Err(ApiError::BadRequest("a queue holds tracks only".into()));
        }
        let entry = Entry {
            item: item.id,
            kind: item.kind,
            title: item.title.clone(),
            artist: None,
            album: None,
        };
        return Ok((vec![entry], 0));
    }
    let (ids, index) = match queue {
        Some(q) => {
            if q.items.is_empty() || q.items.len() > QUEUE_LIMIT {
                return Err(ApiError::BadRequest(format!(
                    "a queue holds 1 to {QUEUE_LIMIT} tracks"
                )));
            }
            if q.items.get(q.index) != Some(&item.id) {
                return Err(ApiError::BadRequest(
                    "the queue's index must point at item_id".into(),
                ));
            }
            (q.items.as_slice(), q.index)
        }
        None => (std::slice::from_ref(&item.id), 0),
    };
    let found: HashMap<i64, crate::api::items::Playable> =
        crate::api::items::playable_ids(state, current, ids)
            .await?
            .into_iter()
            .filter(|p| p.item.kind == ItemKind::Track)
            .map(|p| (p.item.id, p))
            .collect();
    let mut entries = Vec::new();
    let mut start = 0;
    for (n, id) in ids.iter().enumerate() {
        if n == index {
            start = entries.len();
        }
        if let Some(p) = found.get(id) {
            entries.push(Entry {
                item: p.item.id,
                kind: p.item.kind,
                title: p.item.title.clone(),
                artist: p.artist.clone(),
                album: p.album.clone(),
            });
        }
    }
    // The item itself is visible (checked by the caller); only the others may be left out.
    if entries.get(start).is_none_or(|e| e.item != item.id) {
        return Err(ApiError::NotFound);
    }
    Ok((entries, start))
}

/// `POST /cast/{receiver}/play` for a DLNA renderer (the caller's checks are done): plays
/// `queue` from `index`.
pub(crate) async fn play(
    state: &AppState,
    current: &CurrentUser,
    renderer_id: i64,
    (queue, index): (Vec<Entry>, usize),
    body: &crate::api::cast::CastPlay,
    base: String,
) -> Result<(), ApiError> {
    let renderer = state.dlna.get(renderer_id).ok_or(ApiError::NotFound)?;
    if renderer.speaker() && queue.iter().any(|e| e.kind != ItemKind::Track) {
        return Err(ApiError::BadRequest(format!(
            "{} is a speaker: it plays music only",
            renderer.name
        )));
    }
    // A new cast replaces what played there.
    if let Some(previous) = state
        .receivers
        .dlna
        .casts
        .lock()
        .expect("casts lock")
        .remove(&renderer_id)
    {
        previous.abort();
        state
            .transcoder
            .stop(&previous.live.lock().expect("cast lock").session.session_id);
    }
    let choices = Choices {
        audio: body.audio_stream,
        subtitle: body.subtitle_stream,
    };
    let start = body.start.unwrap_or(0.0).max(0.0);
    let target = Target {
        renderer,
        caster: CurrentUser {
            user: current.user.clone(),
            session_id: current.session_id,
            scope: current.scope,
        },
        queue,
        base,
    };
    let session = load(state, &target, index, start, choices).await?;
    let cast = Arc::new(DlnaCast {
        target,
        live: Mutex::new(Live {
            index,
            session,
            choices,
            state: None,
        }),
        poller: Mutex::new(None),
        switching: tokio::sync::Mutex::new(()),
    });
    state
        .receivers
        .dlna
        .casts
        .lock()
        .expect("casts lock")
        .insert(renderer_id, Arc::clone(&cast));
    let poller = tokio::spawn(poll(state.clone(), renderer_id, Arc::clone(&cast)));
    *cast.poller.lock().expect("cast lock") = Some(poller.abort_handle());
    info!(
        renderer = cast.renderer.name,
        item = cast.queue[index].item,
        queue = cast.queue.len(),
        "cast to a DLNA renderer"
    );
    Ok(())
}

impl DlnaCast {
    fn abort(&self) {
        if let Some(poller) = self.poller.lock().expect("cast lock").take() {
            poller.abort();
        }
    }

    async fn transport(
        &self,
        state: &AppState,
        action: &str,
        extra: &[(&str, String)],
    ) -> Result<(), ApiError> {
        let mut args = vec![("InstanceID", "0".to_owned())];
        args.extend(extra.iter().map(|(k, v)| (*k, v.clone())));
        state
            .dlna
            .action(&self.renderer.av_transport, "AVTransport", action, &args)
            .await
            .map(|_| ())
            .map_err(|e| unavailable(&self.renderer, e))
    }
}

/// The TV's state now, as the remote shows it (positions in the file).
async fn read_state(state: &AppState, cast: &DlnaCast) -> anyhow::Result<(CastState, String)> {
    let av = &cast.renderer.av_transport;
    let instance = [("InstanceID", "0".to_owned())];
    let position = state
        .dlna
        .action(av, "AVTransport", "GetPositionInfo", &instance)
        .await?;
    let transport = state
        .dlna
        .action(av, "AVTransport", "GetTransportInfo", &instance)
        .await?;
    let volume = match &cast.renderer.rendering {
        Some(rendering) => state
            .dlna
            .action(
                rendering,
                "RenderingControl",
                "GetVolume",
                &[("InstanceID", "0".into()), ("Channel", "Master".into())],
            )
            .await
            .ok()
            .and_then(|v| v.get("CurrentVolume").and_then(|v| v.parse::<f64>().ok()))
            .map(|v| (v / 100.0).clamp(0.0, 1.0)),
        None => None,
    };
    let transport = transport
        .get("CurrentTransportState")
        .cloned()
        .unwrap_or_default();
    let live = cast.live.lock().expect("cast lock");
    let session = &live.session;
    let origin = if session.method == Method::Direct {
        0.0
    } else {
        session.start
    };
    let relative = position
        .get("RelTime")
        .and_then(|t| dlna::seconds(t))
        .unwrap_or(0.0);
    let duration = session
        .duration
        .or_else(|| position.get("TrackDuration").and_then(|t| dlna::seconds(t)))
        .unwrap_or(0.0);
    let state = CastState {
        grant: String::new(),
        position: (origin + relative).min(duration.max(origin + relative)),
        duration,
        paused: transport == "PAUSED_PLAYBACK",
        stopped: false,
        volume: volume.unwrap_or(1.0),
        audio_stream: live.choices.audio.or(session.audio_stream),
        subtitle_stream: live.choices.subtitle,
        audio_tracks: session.audio_tracks.clone(),
        subtitle_tracks: session.subtitle_tracks.clone(),
    };
    Ok((state, transport))
}

/// The `cast.state` event: the state, and the entry playing (its item and place in the queue).
fn event(renderer_id: i64, cast: &DlnaCast, state: &CastState) -> serde_json::Value {
    let (index, entry) = cast.current();
    json!({ "receiver": renderer_id, "item_id": entry.item, "index": index, "state": state })
}

/// Follows the renderer every second until the cast ends, and moves through the queue.
async fn poll(state: AppState, renderer_id: i64, cast: Arc<DlnaCast>) {
    let mut tick = tokio::time::interval(POLL_EVERY);
    let mut failures = 0;
    let mut played = false;
    let mut saved: Option<(Instant, bool)> = None;
    let mut playing_session = String::new();
    loop {
        tick.tick().await;
        // Sending another title: its first answers would read as the previous one's.
        let Ok(_switching) = cast.switching.try_lock() else {
            continue;
        };
        // The TV reads the stream itself; this keeps the session alive between reads too.
        let session_id = cast
            .live
            .lock()
            .expect("cast lock")
            .session
            .session_id
            .clone();
        state.transcoder.get(&session_id);
        if session_id != playing_session {
            // Restarted (seek in a conversion, another track): the TV stops before playing again.
            playing_session = session_id;
            played = false;
            saved = None;
        }
        let (now, transport) = match read_state(&state, &cast).await {
            Ok(read) => {
                failures = 0;
                read
            }
            Err(e) => {
                failures += 1;
                if failures >= FAILED_POLLS {
                    warn!(
                        renderer = cast.renderer.name,
                        error = format!("{e:#}"),
                        "DLNA renderer stopped answering"
                    );
                    drop(_switching);
                    end(&state, renderer_id, &cast).await;
                    return;
                }
                continue;
            }
        };
        // `TRANSITIONING` (loading, buffering) is neither playing nor an end.
        played |= transport == "PLAYING";
        let finished = played && matches!(transport.as_str(), "STOPPED" | "NO_MEDIA_PRESENT");
        if finished {
            // Where it was at the last poll: a stop near the end is the end of the track.
            let last = cast.live.lock().expect("cast lock").state.clone();
            let (index, _) = cast.current();
            let to_end = last
                .as_ref()
                .is_some_and(|l| l.duration > 0.0 && l.position >= l.duration - END_SLACK);
            if to_end && index + 1 < cast.queue.len() {
                let last = last.expect("checked");
                save_at(&state, &cast, last.duration, last.duration).await;
                match switch(&state, &cast, index + 1).await {
                    Ok(()) => continue,
                    Err(e) => warn!(error = %e, "the next track didn't play"),
                }
            } else if let Some(last) = last.filter(|_| to_end) {
                // The queue is done: the last track counts as played.
                save_at(&state, &cast, last.duration, last.duration).await;
            }
            drop(_switching);
            end(&state, renderer_id, &cast).await;
            return;
        }
        let due =
            saved.is_none_or(|(at, paused)| at.elapsed() >= SAVE_EVERY || paused != now.paused);
        if due && now.duration > 0.0 {
            save(&state, &cast, &now).await;
            saved = Some((Instant::now(), now.paused));
        }
        cast.live.lock().expect("cast lock").state = Some(now.clone());
        state.events.publish_to(
            &[cast.caster.session_id],
            "cast.state",
            event(renderer_id, &cast, &now),
        );
    }
}

async fn save(state: &AppState, cast: &DlnaCast, now: &CastState) {
    save_at(state, cast, now.position.min(now.duration), now.duration).await;
}

async fn save_at(state: &AppState, cast: &DlnaCast, position: f64, duration: f64) {
    let (_, entry) = cast.current();
    if let Err(e) = crate::api::playback::record_progress(
        state,
        &cast.caster.user,
        entry.item,
        position,
        duration,
    )
    .await
    {
        warn!(error = %e, "cast progress not saved");
    }
}

/// Plays entry `index` of the queue from its start (the caller holds `switching`).
async fn switch(state: &AppState, cast: &DlnaCast, index: usize) -> Result<(), ApiError> {
    let previous = cast
        .live
        .lock()
        .expect("cast lock")
        .session
        .session_id
        .clone();
    let choices = Choices {
        audio: None,
        subtitle: None,
    };
    let session = load(state, cast, index, 0.0, choices).await?;
    {
        let mut live = cast.live.lock().expect("cast lock");
        live.index = index;
        live.session = session;
        live.choices = choices;
        live.state = None;
    }
    state.transcoder.stop(&previous);
    Ok(())
}

/// Ends a cast: progress saved, the caster told, the stream stopped.
async fn end(state: &AppState, renderer_id: i64, cast: &Arc<DlnaCast>) {
    let removed = {
        let mut casts = state.receivers.dlna.casts.lock().expect("casts lock");
        match casts.get(&renderer_id) {
            Some(current) if Arc::ptr_eq(current, cast) => casts.remove(&renderer_id),
            _ => None,
        }
    };
    if removed.is_none() {
        return;
    }
    let (last, session_id) = {
        let live = cast.live.lock().expect("cast lock");
        (live.state.clone(), live.session.session_id.clone())
    };
    if let Some(mut last) = last {
        if last.duration > 0.0 {
            save(state, cast, &last).await;
        }
        last.stopped = true;
        state.events.publish_to(
            &[cast.caster.session_id],
            "cast.state",
            event(renderer_id, cast, &last),
        );
    }
    state.transcoder.stop(&session_id);
}

/// `POST /cast/{receiver}/control` for a DLNA renderer (the caster's check is done).
pub(crate) async fn control(
    state: &AppState,
    renderer_id: i64,
    command: CastControl,
) -> Result<(), ApiError> {
    let cast = state
        .receivers
        .dlna
        .get(renderer_id)
        .ok_or(ApiError::NotFound)?;
    match command {
        CastControl::Play => {
            cast.transport(state, "Play", &[("Speed", "1".into())])
                .await
        }
        CastControl::Pause => cast.transport(state, "Pause", &[]).await,
        CastControl::Next | CastControl::Previous | CastControl::Jump(_) => {
            let _switching = cast.switching.lock().await;
            let (index, _) = cast.current();
            let to = match command {
                CastControl::Next => index + 1,
                // From the first track: that one again.
                CastControl::Previous => index.saturating_sub(1),
                CastControl::Jump(to) => to,
                _ => unreachable!("matched above"),
            };
            if to >= cast.queue.len() {
                return Err(ApiError::BadRequest("the queue has no such track".into()));
            }
            // Where the leaving track was.
            let last = cast.live.lock().expect("cast lock").state.clone();
            if let Some(last) = last.filter(|l| l.duration > 0.0) {
                save(state, &cast, &last).await;
            }
            switch(state, &cast, to).await
        }
        CastControl::Volume(volume) => {
            let rendering = cast.renderer.rendering.as_ref().ok_or_else(|| {
                ApiError::BadRequest(format!("{} has no volume control", cast.renderer.name))
            })?;
            let args = [
                ("InstanceID", "0".to_owned()),
                ("Channel", "Master".into()),
                (
                    "DesiredVolume",
                    format!("{}", (volume * 100.0).round() as i64),
                ),
            ];
            state
                .dlna
                .action(rendering, "RenderingControl", "SetVolume", &args)
                .await
                .map(|_| ())
                .map_err(|e| unavailable(&cast.renderer, e))
        }
        CastControl::Stop => {
            let _ = cast.transport(state, "Stop", &[]).await;
            cast.abort();
            end(state, renderer_id, &cast).await;
            Ok(())
        }
        CastControl::Seek(seconds) => {
            let direct = cast.live.lock().expect("cast lock").session.method == Method::Direct;
            if direct {
                cast.transport(
                    state,
                    "Seek",
                    &[("Unit", "REL_TIME".into()), ("Target", dlna::time(seconds))],
                )
                .await
            } else {
                // A conversion can't seek: it starts again from there.
                restart(state, &cast, seconds, |c| c).await
            }
        }
        CastControl::Audio(index) => {
            let at = position(&cast);
            restart(state, &cast, at, |c| Choices {
                audio: Some(index),
                ..c
            })
            .await
        }
        CastControl::Subtitle(index) => {
            let at = position(&cast);
            restart(state, &cast, at, |c| Choices {
                subtitle: index,
                ..c
            })
            .await
        }
    }
}

fn position(cast: &DlnaCast) -> f64 {
    cast.live
        .lock()
        .expect("cast lock")
        .state
        .as_ref()
        .map_or(0.0, |s| s.position)
}

/// Plays again from `at` with changed choices (the TV can't switch tracks or seek a stream).
async fn restart(
    state: &AppState,
    cast: &DlnaCast,
    at: f64,
    change: impl Fn(Choices) -> Choices,
) -> Result<(), ApiError> {
    let (previous, choices, index) = {
        let live = cast.live.lock().expect("cast lock");
        (
            live.session.session_id.clone(),
            change(live.choices),
            live.index,
        )
    };
    let session = load(state, cast, index, at, choices).await?;
    {
        let mut live = cast.live.lock().expect("cast lock");
        live.session = session;
        live.choices = choices;
    }
    if previous != cast.live.lock().expect("cast lock").session.session_id {
        state.transcoder.stop(&previous);
    }
    Ok(())
}
