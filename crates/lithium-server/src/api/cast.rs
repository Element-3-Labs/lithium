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

/// What kind of screen a receiver is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum ReceiverKind {
    Tv,
    Desktop,
    Browser,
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

/// Leave for a receiver session to play a file as its caster (see `play`).
#[derive(Debug, Clone)]
struct Grant {
    caster_session: i64,
    file: i64,
    receiver: i64,
    expires: Instant,
}

/// The receivers connected now, by device session (local accounts only), and what was cast to them.
#[derive(Default)]
pub struct Receivers {
    live: Mutex<HashMap<i64, Live>>,
    grants: Mutex<HashMap<String, Grant>>,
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
}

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
        })
        .collect();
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
    ApiPath(receiver): ApiPath<i64>,
    ApiJson(body): ApiJson<CastPlay>,
) -> Result<StatusCode, ApiError> {
    if current.user.kind != UserKind::Local {
        return Err(ApiError::Forbidden);
    }
    if !state.receivers.is_live(receiver) {
        return Err(ApiError::NotFound);
    }
    let item = crate::api::items::visible_item(&state, &current, body.item_id).await?;
    if !crate::api::playback::playable(item.kind) {
        return Err(ApiError::BadRequest(
            "only movies, episodes, tracks and videos can be cast".into(),
        ));
    }
    // The title page's choice: the first file by path.
    let file: i64 =
        sqlx::query_scalar("SELECT id FROM media_files WHERE item_id = ? ORDER BY path LIMIT 1")
            .bind(item.id)
            .fetch_optional(&state.db)
            .await?
            .ok_or(ApiError::NotFound)?;
    let device: String = sqlx::query_scalar("SELECT name FROM sessions WHERE id = ?")
        .bind(current.session_id)
        .fetch_one(&state.db)
        .await?;
    let grant = state.receivers.grant(Grant {
        caster_session: current.session_id,
        file,
        receiver,
        expires: Instant::now() + GRANT_LIFETIME,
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
    let user: User = sqlx::query_as(&format!(
        "SELECT {USER_COLUMNS} FROM sessions s JOIN users ON users.id = s.user_id WHERE s.id = ?"
    ))
    .bind(session)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)?;
    Ok(CurrentUser {
        user,
        session_id: session,
    })
}
