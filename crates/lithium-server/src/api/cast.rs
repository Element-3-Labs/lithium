//! Casting to another Lithium screen in the household: receivers announce themselves on their
//! event connection, any local account can list them, start a title on one (played as the
//! caster), and control it; the receiver reports its state back.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::json;
use utoipa::ToSchema;

use crate::AppState;
use crate::api::stream::PlaybackSession;
use crate::auth::{CurrentUser, USER_COLUMNS, User, UserKind};
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::playback::decide::PlaybackRequest;

/// How long a receiver has to start what it was sent.
const GRANT_LIFETIME: Duration = Duration::from_secs(10 * 60);
/// A cast ends when its receiver stops reporting for this long.
const SILENCE: Duration = Duration::from_secs(60);
/// Progress is saved at most this often while playing (and on pause and stop).
const SAVE_EVERY: Duration = Duration::from_secs(10);

/// What kind of screen a receiver is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum ReceiverKind {
    Tv,
    Desktop,
    Browser,
    /// A DLNA/UPnP renderer (a smart TV, console or Kodi) the server drives itself.
    Dlna,
    /// A DLNA renderer that plays music only (a Sonos group, a speaker), driven by the server.
    Speaker,
}

/// A receiver's announcement on its event connection (`{"type": "receiver", "data": …}`).
#[derive(Debug, Deserialize)]
pub struct Announcement {
    /// The screen's name; the device session's name when empty.
    #[serde(default)]
    pub name: String,
    pub kind: ReceiverKind,
}

#[derive(Debug, Clone)]
struct Live {
    name: String,
    kind: ReceiverKind,
    /// Open event connections that announced it (tabs, reconnects).
    connections: usize,
}

/// Leave for a receiver session to play a file as its caster (see `play`), and the cast's state.
#[derive(Debug, Clone)]
struct Grant {
    caster_session: i64,
    caster_user: i64,
    item: i64,
    file: i64,
    receiver: i64,
    expires: Instant,
    /// The receiver's last report.
    state: Option<CastState>,
    /// When progress was last saved.
    saved: Option<Instant>,
}

/// The receivers connected now, by device session (local accounts only), and what was cast to them.
#[derive(Default)]
pub struct Receivers {
    live: Mutex<HashMap<i64, Live>>,
    grants: Mutex<HashMap<String, Grant>>,
    /// What plays on DLNA renderers (negative ids).
    pub dlna: crate::api::cast_dlna::DlnaCasts,
}

impl Receivers {
    /// Session `session` (of a local account) accepts casting on one more connection.
    pub fn announce(&self, session: i64, name: String, kind: ReceiverKind) {
        let mut live = self.live.lock().expect("receivers lock");
        let entry = live.entry(session).or_insert(Live {
            name: name.clone(),
            kind,
            connections: 0,
        });
        entry.name = name;
        entry.kind = kind;
        entry.connections += 1;
    }

    /// One of session `session`'s announcing connections is gone or withdrew.
    pub fn withdraw(&self, session: i64) {
        let mut live = self.live.lock().expect("receivers lock");
        if let Some(entry) = live.get_mut(&session) {
            entry.connections = entry.connections.saturating_sub(1);
            if entry.connections == 0 {
                live.remove(&session);
            }
        }
    }

    /// Whether session `session` is a receiver now.
    pub fn is_live(&self, session: i64) -> bool {
        self.live
            .lock()
            .expect("receivers lock")
            .contains_key(&session)
    }

    /// A new cast to `grant.receiver`, replacing what was cast there before. Returns its id.
    fn grant(&self, grant: Grant) -> String {
        let id = crate::auth::random_secret("");
        let mut grants = self.grants.lock().expect("grants lock");
        let now = Instant::now();
        grants.retain(|_, g| g.receiver != grant.receiver && g.expires > now);
        grants.insert(id.clone(), grant);
        id
    }

    /// Grant `id`, when it is alive and meant for receiver session `receiver`.
    fn granted(&self, id: &str, receiver: i64) -> Option<Grant> {
        self.grants
            .lock()
            .expect("grants lock")
            .get(id)
            .filter(|g| g.receiver == receiver && g.expires > Instant::now())
            .cloned()
    }

    /// Records receiver `receiver`'s report on grant `id`. Returns the grant and whether to save
    /// progress now; a stop ends the grant, and reports keep it alive.
    fn report(&self, id: &str, receiver: i64, state: &CastState) -> Option<(Grant, bool)> {
        let mut grants = self.grants.lock().expect("grants lock");
        let now = Instant::now();
        let grant = grants
            .get_mut(id)
            .filter(|g| g.receiver == receiver && g.expires > now)?;
        let save = state.stopped
            || grant.state.as_ref().map(|s| s.paused) != Some(state.paused)
            || grant.saved.is_none_or(|t| now - t >= SAVE_EVERY);
        if save {
            grant.saved = Some(now);
        }
        grant.state = Some(state.clone());
        grant.expires = now + SILENCE;
        let out = grant.clone();
        if state.stopped {
            grants.remove(id);
        }
        Some((out, save))
    }

    /// The live cast on receiver `receiver`.
    fn cast_on(&self, receiver: i64) -> Option<Grant> {
        let now = Instant::now();
        self.grants
            .lock()
            .expect("grants lock")
            .values()
            .find(|g| g.receiver == receiver && g.expires > now)
            .cloned()
    }

    fn snapshot(&self) -> Vec<(i64, Live)> {
        self.live
            .lock()
            .expect("receivers lock")
            .iter()
            .map(|(id, live)| (*id, live.clone()))
            .collect()
    }
}

/// A screen in the household that can be cast to.
#[derive(Debug, Serialize, ToSchema)]
pub struct Receiver {
    /// Its device session.
    pub id: i64,
    pub name: String,
    pub kind: ReceiverKind,
    /// The caller's own device (the one asking).
    pub this_device: bool,
    /// What was cast to it and is playing, as last reported.
    pub playing: Option<Playing>,
}

/// A cast title playing on a receiver.
#[derive(Debug, Serialize, ToSchema)]
pub struct Playing {
    pub item_id: i64,
    /// The account that cast it.
    pub user_id: i64,
    pub position: f64,
    pub duration: f64,
    pub paused: bool,
}

/// The id and path of the file item `?1` casts: its first by path, as its page plays, else the one
/// on a linked server.
pub(crate) const FIRST_FILE: &str =
    "SELECT id, path FROM (SELECT id, path, 0 AS linked FROM media_files WHERE item_id = ?1
        UNION ALL SELECT id, path, 1 FROM played_files WHERE item_id = ?1 AND id < 0)
     ORDER BY linked, path LIMIT 1";

/// The name an announcement gives, else the device session's own.
pub async fn receiver_name(state: &AppState, session: i64, given: &str) -> String {
    let given = given.trim();
    if !given.is_empty() {
        return given.chars().take(100).collect();
    }
    sqlx::query_scalar("SELECT name FROM sessions WHERE id = ?")
        .bind(session)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten()
        .unwrap_or_else(|| "Lithium".into())
}

/// The household's screens that can be cast to: for a local account, every receiver signed in
/// to a local account of this server; nothing for a friend's (remote) account.
#[utoipa::path(get, path = "/cast/receivers", tag = "playback", responses((status = 200, body = Vec<Receiver>)))]
pub async fn receivers(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<Receiver>>, ApiError> {
    if current.user.kind != UserKind::Local {
        return Ok(Json(Vec::new()));
    }
    let mut out: Vec<Receiver> = state
        .receivers
        .snapshot()
        .into_iter()
        .map(|(id, live)| Receiver {
            id,
            name: live.name,
            kind: live.kind,
            this_device: id == current.session_id,
            playing: state.receivers.cast_on(id).and_then(|g| {
                g.state.map(|s| Playing {
                    item_id: g.item,
                    user_id: g.caster_user,
                    position: s.position,
                    duration: s.duration,
                    paused: s.paused,
                })
            }),
        })
        .collect();
    state.dlna.refresh_groups().await;
    out.extend(
        state
            .dlna
            .listed()
            .into_iter()
            .map(|(id, renderer, name)| Receiver {
                id,
                name,
                kind: if renderer.speaker() {
                    ReceiverKind::Speaker
                } else {
                    ReceiverKind::Dlna
                },
                this_device: false,
                playing: state.receivers.dlna.playing(id),
            }),
    );
    out.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then(a.id.cmp(&b.id))
    });
    Ok(Json(out))
}

/// What to play on a receiver.
#[derive(Debug, Deserialize, ToSchema)]
pub struct CastPlay {
    /// A movie, episode, track or video the caller can see.
    pub item_id: i64,
    /// Start position in seconds.
    pub start: Option<f64>,
    /// Audio stream index (from media info).
    pub audio_stream: Option<i64>,
    /// Subtitle stream index.
    pub subtitle_stream: Option<i64>,
    /// Music for a DLNA receiver: the queue to play through, `item_id` at `index`. Tracks the
    /// caller can't see are left out.
    pub queue: Option<CastQueue>,
}

/// A queue of tracks to play on a DLNA receiver.
#[derive(Debug, Deserialize, ToSchema)]
pub struct CastQueue {
    /// 1 to 500 track ids, in order.
    pub items: Vec<i64>,
    /// Where `item_id` is in `items`.
    pub index: usize,
}

/// Plays an item on a receiver of the household, for the caller: the receiver gets a targeted
/// `cast.play` event with a grant to start it as the caller.
#[utoipa::path(
    post,
    path = "/cast/{receiver}/play",
    tag = "playback",
    params(("receiver" = i64, Path, description = "The receiver's id")),
    request_body = CastPlay,
    responses(
        (status = 204, description = "Sent to the receiver"),
        (status = 403, body = crate::error::Problem),
        (status = 404, description = "No such receiver, or the item isn't visible", body = crate::error::Problem),
    )
)]
pub async fn play(
    State(state): State<AppState>,
    current: CurrentUser,
    headers: axum::http::HeaderMap,
    ApiPath(receiver): ApiPath<i64>,
    ApiJson(body): ApiJson<CastPlay>,
) -> Result<StatusCode, ApiError> {
    if current.user.kind != UserKind::Local {
        return Err(ApiError::Forbidden);
    }
    // Negative ids are DLNA renderers, which the server drives itself.
    let live = if receiver < 0 {
        state.dlna.get(receiver).is_some()
    } else {
        state.receivers.is_live(receiver)
    };
    if !live {
        return Err(ApiError::NotFound);
    }
    let item = crate::api::items::visible_item(&state, &current, body.item_id).await?;
    if !crate::api::playback::playable(item.kind) {
        return Err(ApiError::BadRequest(
            "only movies, episodes, tracks and videos can be cast".into(),
        ));
    }
    // The title page's choice: the first file by path.
    let (file, _): (i64, String) = sqlx::query_as(FIRST_FILE)
        .bind(item.id)
        .fetch_optional(&state.db)
        .await?
        // A streaming library's title has no file: it streams only in Lithium's own player.
        .ok_or_else(|| {
            ApiError::BadRequest(
                "this title streams from a torrent and can't be played on another screen yet"
                    .into(),
            )
        })?;
    if receiver < 0 {
        let base = lan_base(host(&headers), state.config.port).ok_or_else(|| {
            ApiError::BadRequest("the server has no address on the local network".into())
        })?;
        let queue =
            crate::api::cast_dlna::queue_of(&state, &current, &item, body.queue.as_ref()).await?;
        crate::api::cast_dlna::play(&state, &current, receiver, queue, &body, base).await?;
        return Ok(StatusCode::NO_CONTENT);
    }
    if body.queue.is_some() {
        return Err(ApiError::BadRequest(
            "only speakers and DLNA TVs play a queue".into(),
        ));
    }
    let device: String = sqlx::query_scalar("SELECT name FROM sessions WHERE id = ?")
        .bind(current.session_id)
        .fetch_one(&state.db)
        .await?;
    let grant = state.receivers.grant(Grant {
        caster_session: current.session_id,
        caster_user: current.user.id,
        item: item.id,
        file,
        receiver,
        expires: Instant::now() + GRANT_LIFETIME,
        state: None,
        saved: None,
    });
    state.events.publish_to(
        &[receiver],
        "cast.play",
        json!({
            "grant": grant,
            "item": { "id": item.id, "kind": item.kind, "title": item.title, "poster_url": item.poster_url },
            "start": body.start.unwrap_or(0.0).max(0.0),
            "audio_stream": body.audio_stream,
            "subtitle_stream": body.subtitle_stream,
            "from": { "user": current.user.display_name, "device": device },
        }),
    );
    Ok(StatusCode::NO_CONTENT)
}

/// Starts the playback a receiver was sent, with the receiver's capabilities. The session runs
/// as the caster: their access, age limit and audio language apply.
#[utoipa::path(
    post,
    path = "/cast/grants/{grant}/playback",
    operation_id = "start_cast_playback",
    tag = "playback",
    params(("grant" = String, Path, description = "The grant from `cast.play`")),
    request_body = PlaybackRequest,
    responses(
        (status = 200, body = PlaybackSession),
        (status = 404, description = "Unknown or expired grant, or not this receiver's", body = crate::error::Problem),
        (status = 422, description = "This device cannot play the file", body = crate::error::Problem),
        (status = 503, description = "Too many conversions running, or FFmpeg missing", body = crate::error::Problem),
    )
)]
pub async fn grant_playback(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(grant): ApiPath<String>,
    ApiJson(request): ApiJson<PlaybackRequest>,
) -> Result<Json<PlaybackSession>, ApiError> {
    let grant = state
        .receivers
        .granted(&grant, current.session_id)
        .ok_or(ApiError::NotFound)?;
    let caster = caster(&state, grant.caster_session).await?;
    Ok(Json(
        crate::api::stream::start_file(&state, &caster, grant.file, request).await?,
    ))
}

/// The caster, as signed in on its device session (gone when that device signed out).
async fn caster(state: &AppState, session: i64) -> Result<CurrentUser, ApiError> {
    let user: User = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {USER_COLUMNS} FROM sessions s JOIN users ON users.id = s.user_id WHERE s.id = ?"
    )))
    .bind(session)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)?;
    Ok(CurrentUser {
        user,
        session_id: session,
        scope: None,
    })
}

/// A receiver's report on what it plays for its caster.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CastState {
    /// The grant from `cast.play`.
    pub grant: String,
    /// Seconds.
    pub position: f64,
    /// Seconds; 0 while unknown.
    pub duration: f64,
    pub paused: bool,
    /// The player closed: the cast ends.
    #[serde(default)]
    pub stopped: bool,
    /// 0 to 1.
    pub volume: f64,
    pub audio_stream: Option<i64>,
    pub subtitle_stream: Option<i64>,
    #[serde(default)]
    pub audio_tracks: Vec<crate::api::stream::AudioTrack>,
    #[serde(default)]
    pub subtitle_tracks: Vec<crate::api::stream::SubtitleTrack>,
}

/// A receiver reports its state: saved as the caster's progress, and sent to the caster's
/// device as a targeted `cast.state` event.
#[utoipa::path(
    put,
    path = "/cast/state",
    tag = "playback",
    request_body = CastState,
    responses(
        (status = 204, description = "Recorded"),
        (status = 404, description = "The cast ended, or the grant isn't this receiver's", body = crate::error::Problem),
    )
)]
pub async fn report_state(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<CastState>,
) -> Result<StatusCode, ApiError> {
    let valid = body.position.is_finite()
        && body.duration.is_finite()
        && body.position >= 0.0
        && body.duration >= 0.0
        && (0.0..=1.0).contains(&body.volume);
    if !valid {
        return Err(ApiError::BadRequest(
            "position and duration must be ≥ 0 (seconds), volume between 0 and 1".into(),
        ));
    }
    let (grant, save) = state
        .receivers
        .report(&body.grant, current.session_id, &body)
        .ok_or(ApiError::NotFound)?;
    if save && body.duration > 0.0 {
        let caster = caster(&state, grant.caster_session).await?;
        crate::api::playback::record_progress(
            &state,
            &caster,
            grant.item,
            body.position.min(body.duration),
            body.duration,
        )
        .await?;
    }
    state.events.publish_to(
        &[grant.caster_session],
        "cast.state",
        json!({ "receiver": current.session_id, "item_id": grant.item, "state": body }),
    );
    Ok(StatusCode::NO_CONTENT)
}

/// A command for a receiver's player.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[serde(tag = "action", content = "value", rename_all = "lowercase")]
pub enum CastControl {
    Play,
    Pause,
    /// Seconds.
    Seek(f64),
    /// Audio stream index.
    Audio(i64),
    /// Subtitle stream index, or none.
    Subtitle(Option<i64>),
    /// 0 to 1.
    Volume(f64),
    Stop,
    /// The queue's next track (DLNA receivers).
    Next,
    /// The queue's previous track (DLNA receivers).
    Previous,
    /// A place in the queue (DLNA receivers).
    Jump(usize),
}

/// Controls what the caller cast to a receiver; sent to it as a targeted `cast.control` event.
#[utoipa::path(
    post,
    path = "/cast/{receiver}/control",
    tag = "playback",
    params(("receiver" = i64, Path, description = "The receiver's id")),
    request_body = CastControl,
    responses(
        (status = 204, description = "Sent to the receiver"),
        (status = 403, description = "Someone else cast to it", body = crate::error::Problem),
        (status = 404, description = "Nothing cast to this receiver", body = crate::error::Problem),
    )
)]
pub async fn control(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(receiver): ApiPath<i64>,
    ApiJson(body): ApiJson<CastControl>,
) -> Result<StatusCode, ApiError> {
    let valid = match body {
        CastControl::Seek(s) => s.is_finite() && s >= 0.0,
        CastControl::Volume(v) => (0.0..=1.0).contains(&v),
        _ => true,
    };
    if !valid {
        return Err(ApiError::BadRequest(
            "seek must be ≥ 0 seconds, volume between 0 and 1".into(),
        ));
    }
    if receiver < 0 {
        match state.receivers.dlna.caster_is(receiver, current.user.id) {
            None => return Err(ApiError::NotFound),
            Some(false) => return Err(ApiError::Forbidden),
            Some(true) => crate::api::cast_dlna::control(&state, receiver, body).await?,
        }
        return Ok(StatusCode::NO_CONTENT);
    }
    let grant = state
        .receivers
        .cast_on(receiver)
        .ok_or(ApiError::NotFound)?;
    if grant.caster_user != current.user.id {
        return Err(ApiError::Forbidden);
    }
    if matches!(
        body,
        CastControl::Next | CastControl::Previous | CastControl::Jump(_)
    ) {
        return Err(ApiError::BadRequest(
            "only speakers and DLNA TVs play a queue".into(),
        ));
    }
    state
        .events
        .publish_to(&[receiver], "cast.control", json!(body));
    Ok(StatusCode::NO_CONTENT)
}

/// The `Host` a request was sent to.
pub fn host(headers: &axum::http::HeaderMap) -> Option<&str> {
    headers
        .get(axum::http::header::HOST)
        .and_then(|h| h.to_str().ok())
}

/// Whether `ip` is on a local network: private IPv4 (RFC 1918) or link-local.
pub fn is_lan(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v4) => v4.is_private() || v4.is_link_local(),
        std::net::IpAddr::V6(_) => false,
    }
}

/// The address the system routes outward from (a UDP "connect" sends nothing).
fn outbound_ip() -> Option<std::net::IpAddr> {
    let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("192.0.2.1:9").ok()?;
    socket.local_addr().ok().map(|a| a.ip())
}

/// The base URL devices on the LAN reach the server at, from the `Host` the request came in on:
/// that host when it's a LAN address, else the server's own LAN address on the same port. A host
/// without a port (a domain behind a proxy) gives the port the server listens on (`listening`), not
/// the proxy's.
pub fn lan_base(host: Option<&str>, listening: u16) -> Option<String> {
    lan_base_with(host, outbound_ip(), listening)
}

fn lan_base_with(
    host: Option<&str>,
    outbound: Option<std::net::IpAddr>,
    listening: u16,
) -> Option<String> {
    let host = host.unwrap_or("");
    if let Ok(addr) = host.parse::<std::net::SocketAddr>()
        && is_lan(addr.ip())
    {
        return Some(format!("http://{host}"));
    }
    let port = host
        .rsplit_once(':')
        .and_then(|(_, p)| p.parse::<u16>().ok())
        .unwrap_or(listening);
    outbound
        .filter(|ip| is_lan(*ip))
        .map(|ip| format!("http://{ip}:{port}"))
}

/// Where casting devices fetch streams from.
#[derive(Debug, Serialize, ToSchema)]
pub struct CastLan {
    /// `http://<LAN address>:<port>`; none when the server isn't on a local network.
    pub url: Option<String>,
}

/// The server's address on the local network, for casting devices and apps at home (local accounts only).
#[utoipa::path(get, path = "/cast/lan", tag = "playback", responses((status = 200, body = CastLan)))]
pub async fn lan(
    State(state): State<AppState>,
    current: CurrentUser,
    headers: axum::http::HeaderMap,
) -> Result<Json<CastLan>, ApiError> {
    let url = if current.user.kind == UserKind::Local {
        crate::api::server_settings::home_address(&state, host(&headers)).await?
    } else {
        None
    };
    Ok(Json(CastLan { url }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::IpAddr;

    #[test]
    fn lan_addresses_are_private_or_link_local() {
        for ip in ["192.168.1.20", "10.0.0.2", "172.16.4.1", "169.254.3.3"] {
            assert!(is_lan(ip.parse().unwrap()), "{ip}");
        }
        for ip in ["127.0.0.1", "8.8.8.8", "::1", "fe80::1"] {
            assert!(!is_lan(ip.parse().unwrap()), "{ip}");
        }
    }

    #[test]
    fn the_lan_base_prefers_the_host_asked_then_the_outbound_address() {
        let out: Option<IpAddr> = Some("192.168.1.20".parse().unwrap());
        assert_eq!(
            lan_base_with(Some("10.0.0.5:8096"), out, 8730).as_deref(),
            Some("http://10.0.0.5:8096")
        );
        assert_eq!(
            lan_base_with(Some("localhost:18850"), out, 8730).as_deref(),
            Some("http://192.168.1.20:18850")
        );
        assert_eq!(
            lan_base_with(Some("lithium.example.com"), out, 8730).as_deref(),
            // Behind a proxy: the port the server listens on, not the proxy's.
            Some("http://192.168.1.20:8730")
        );
        let public: Option<IpAddr> = Some("203.0.113.7".parse().unwrap());
        assert_eq!(lan_base_with(Some("localhost:8096"), public, 8730), None);
    }
}
