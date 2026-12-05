//! Casting to a DLNA renderer: the server plays the title on the TV for the caster, follows it
//! (position every second, progress for the caster, `cast.state` to the caster's device), and
//! applies the remote's commands.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::json;
use tracing::{info, warn};

use crate::AppState;
use crate::api::cast::{CastControl, CastState, Playing};
use crate::api::stream::PlaybackSession;
use crate::auth::CurrentUser;
use crate::dlna::{self, Renderer};
use crate::error::ApiError;
use crate::playback::decide::{Capabilities, PlaybackRequest};

/// How often the TV is asked where it is.
const POLL_EVERY: Duration = Duration::from_secs(1);
/// Progress is saved at most this often while playing (and on pause and stop).
const SAVE_EVERY: Duration = Duration::from_secs(10);
/// The cast ends after this many failed polls in a row (the TV was switched off).
const FAILED_POLLS: u32 = 3;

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

struct Live {
    session: PlaybackSession,
    choices: Choices,
    state: Option<CastState>,
}

/// What is cast where, for whom.
pub struct Target {
    renderer: Arc<Renderer>,
    caster: CurrentUser,
    item: i64,
    title: String,
    file: i64,
    /// The server's LAN base URL the TV fetches from.
    base: String,
}

/// A title playing on a DLNA renderer for its caster.
pub struct DlnaCast {
    target: Target,
    live: Mutex<Live>,
    poller: Mutex<Option<tokio::task::AbortHandle>>,
}

impl std::ops::Deref for DlnaCast {
    type Target = Target;
    fn deref(&self) -> &Target {
        &self.target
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
            item_id: cast.item,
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

/// Opens a session for the TV (as the caster) at `start` and sets it playing there.
async fn load(
    state: &AppState,
    cast: &Target,
    start: f64,
    choices: Choices,
) -> Result<PlaybackSession, ApiError> {
    let request = PlaybackRequest {
        capabilities: capabilities(&cast.renderer),
        audio_stream: choices.audio,
        subtitle_stream: choices.subtitle,
        start: Some(start),
        lan: true,
        progressive: true,
        ..PlaybackRequest::default()
    };
    let mut session =
        crate::api::stream::start_file(state, &cast.caster, cast.file, request).await?;
    session.on_lan(&cast.base);
    let progressive = session.url.ends_with("/stream.ts");
    let (mime, flags) = if progressive {
        ("video/mp2t", dlna::STREAMING_FLAGS)
    } else {
        let path: String = sqlx::query_scalar("SELECT path FROM media_files WHERE id = ?")
            .bind(cast.file)
            .fetch_one(&state.db)
            .await?;
        let ts = [".ts", ".m2ts", ".mts"]
            .iter()
            .any(|e| path.to_lowercase().ends_with(e));
        (
            if ts { "video/mp2t" } else { "video/mp4" },
            dlna::FILE_FLAGS,
        )
    };
    let av = &cast.renderer.av_transport;
    let metadata = dlna::didl(&cast.title, &session.url, mime, flags);
    let set = [
        ("InstanceID", "0".to_owned()),
        ("CurrentURI", session.url.clone()),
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
    if !progressive && start > 0.0 {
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

/// `POST /cast/{receiver}/play` for a DLNA renderer (the caller's checks are done).
pub(crate) async fn play(
    state: &AppState,
    current: &CurrentUser,
    renderer_id: i64,
    item: &crate::api::items::Item,
    file: i64,
    body: &crate::api::cast::CastPlay,
    base: String,
) -> Result<(), ApiError> {
    let renderer = state.dlna.get(renderer_id).ok_or(ApiError::NotFound)?;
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
        item: item.id,
        title: item.title.clone(),
        file,
        base,
    };
    let session = load(state, &target, start, choices).await?;
    let cast = Arc::new(DlnaCast {
        target,
        live: Mutex::new(Live {
            session,
            choices,
            state: None,
        }),
        poller: Mutex::new(None),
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
        item = item.id,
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
    let origin = if session.method == crate::playback::decide::Method::Direct {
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

/// Follows the TV every second until the cast ends.
async fn poll(state: AppState, renderer_id: i64, cast: Arc<DlnaCast>) {
    let mut tick = tokio::time::interval(POLL_EVERY);
    let mut failures = 0;
    let mut played = false;
    let mut saved: Option<(Instant, bool)> = None;
    let mut playing_session = String::new();
    loop {
        tick.tick().await;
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
                    end(&state, renderer_id, &cast).await;
                    return;
                }
                continue;
            }
        };
        played |= transport == "PLAYING";
        let finished = played && matches!(transport.as_str(), "STOPPED" | "NO_MEDIA_PRESENT");
        let due =
            saved.is_none_or(|(at, paused)| at.elapsed() >= SAVE_EVERY || paused != now.paused);
        if (due || finished) && now.duration > 0.0 {
            save(&state, &cast, &now).await;
            saved = Some((Instant::now(), now.paused));
        }
        cast.live.lock().expect("cast lock").state = Some(now.clone());
        if finished {
            end(&state, renderer_id, &cast).await;
            return;
        }
        state.events.publish_to(
            &[cast.caster.session_id],
            "cast.state",
            json!({ "receiver": renderer_id, "item_id": cast.item, "state": now }),
        );
    }
}

async fn save(state: &AppState, cast: &DlnaCast, now: &CastState) {
    let position = now.position.min(now.duration);
    if let Err(e) = crate::api::playback::record_progress(
        state,
        &cast.caster.user,
        cast.item,
        position,
        now.duration,
    )
    .await
    {
        warn!(error = %e, "cast progress not saved");
    }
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
            json!({ "receiver": renderer_id, "item_id": cast.item, "state": last }),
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
            let direct = cast.live.lock().expect("cast lock").session.method
                == crate::playback::decide::Method::Direct;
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
    let (previous, choices) = {
        let live = cast.live.lock().expect("cast lock");
        (live.session.session_id.clone(), change(live.choices))
    };
    let session = load(state, cast, at, choices).await?;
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
