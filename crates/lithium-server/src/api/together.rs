//! Watch together, for apps: start a group on a title, join one by its code, play, pause, seek
//! and buffer for everyone, invite people, leave. Members hear each change as a `together` event
//! (the group), and `together.ended` (`{code}`) when it's gone.
//!
//! A group lives on the server of its title. People of a linked server reach it through their own
//! server: it forwards their calls over the link (as its link account, naming the member in `as`)
//! and relays the group's changes to them, waiting on `GET /together/{code}/wait`.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use axum::Json;
use axum::extract::{Query, State};
use axum::http::{Method, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::json;
use utoipa::{IntoParams, ToSchema};

use super::AppState;
use super::items::visible_item;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::linked::{CallError, Link};
use crate::together::{GroupView, Refused, Who};

/// How long a linked server's wait for a change lasts.
const WAIT: Duration = Duration::from_secs(20);

/// A member of a linked server, as its server names them.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct Guest {
    /// Its server's key for the member (letters and digits).
    pub key: String,
    pub name: String,
}

/// A group, and which member is the caller.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct TogetherJoined {
    pub group: GroupView,
    /// The caller's member key (`by` in later changes).
    pub me: String,
}

/// Groups on linked servers this server's people are in: the link, and their device sessions.
struct Remote {
    link: i64,
    sessions: Vec<i64>,
}

static REMOTE: LazyLock<Mutex<HashMap<String, Remote>>> = LazyLock::new(Mutex::default);

fn remote_link(code: &str) -> Option<i64> {
    REMOTE
        .lock()
        .expect("remote lock")
        .get(code)
        .map(|r| r.link)
}

fn refused(e: Refused) -> ApiError {
    match e {
        Refused::NoGroup => ApiError::NotFound,
        Refused::NotMember => {
            ApiError::Rejected(StatusCode::FORBIDDEN, "You’re not in this group.".into())
        }
        Refused::Full => ApiError::Conflict(format!(
            "This group is full ({} people).",
            crate::together::MOST
        )),
    }
}

fn call_error(e: CallError) -> ApiError {
    match e {
        CallError::Refused(StatusCode::NOT_FOUND, _) => ApiError::NotFound,
        CallError::Refused(status, detail) => ApiError::Rejected(status, detail),
        CallError::Unreachable(_) => ApiError::Rejected(
            StatusCode::BAD_GATEWAY,
            "The friend’s server can’t be reached right now.".into(),
        ),
    }
}

/// The caller as a member: a person of a linked server when it's a link account, else this device.
async fn who(
    state: &AppState,
    current: &CurrentUser,
    guest: Option<&Guest>,
) -> Result<(Who, String), ApiError> {
    let linked: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM server_links WHERE user_id = ?)")
            .bind(current.user.id)
            .fetch_one(&state.db)
            .await?;
    if !linked {
        return Ok((
            Who::Session(current.session_id),
            current.user.display_name.clone(),
        ));
    }
    let guest = guest
        .ok_or_else(|| ApiError::BadRequest("a linked server names its member in `as`".into()))?;
    let name = guest.name.trim();
    if guest.key.is_empty()
        || guest.key.len() > 64
        || !guest.key.chars().all(|c| c.is_ascii_alphanumeric())
        || name.is_empty()
        || name.chars().count() > 100
    {
        return Err(ApiError::BadRequest(
            "`as` needs a key (letters and digits) and a name".into(),
        ));
    }
    Ok((
        Who::Linked(current.user.id, guest.key.clone()),
        name.to_owned(),
    ))
}

/// Tells this server's members of group `code` how it is now.
fn tell(state: &AppState, code: &str, view: &GroupView) {
    state
        .events
        .publish_to(&state.together.sessions(code), "together", json!(view));
}

// The friend's side of a group on a linked server.

/// The key a linked server knows this device by: unique across servers.
fn guest_key(state: &AppState, session: i64) -> String {
    format!("{}x{session}", server_tag(state))
}

fn server_tag(state: &AppState) -> String {
    state
        .identity
        .server_id
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(8)
        .collect()
}

fn guest(state: &AppState, current: &CurrentUser) -> Guest {
    Guest {
        key: guest_key(state, current.session_id),
        name: current.user.display_name.clone(),
    }
}

/// A group of a linked server as this server's apps see it: this server's copy of its title, and
/// its own members' keys (`s<session>`).
async fn translated(state: &AppState, link: i64, mut view: GroupView) -> GroupView {
    if let Ok(Some(id)) = sqlx::query_scalar::<_, i64>(
        "SELECT id FROM items WHERE link_id = ? AND link_remote_id = ?",
    )
    .bind(link)
    .bind(view.item_id)
    .fetch_optional(&state.db)
    .await
    {
        view.item_id = id;
    }
    // The friend's server keys our devices `l<link account>-<tag>x<session>`.
    let mine = format!("-{}x", server_tag(state));
    let local = |key: &str| {
        key.find(&mine)
            .map(|at| format!("s{}", &key[at + mine.len()..]))
    };
    for member in &mut view.members {
        if let Some(key) = local(&member.key) {
            member.key = key;
        }
    }
    view.host = local(&view.host).unwrap_or(view.host);
    view.by = view.by.map(|by| local(&by).unwrap_or(by));
    view
}

async fn forward(
    state: &AppState,
    link: &Link,
    method: Method,
    path: &str,
    body: serde_json::Value,
) -> Result<GroupView, ApiError> {
    let bytes = crate::linked::send(
        state,
        &link.server_key,
        method,
        &format!("/api/v1{path}"),
        Some(&link.token),
        Some(body.to_string().into_bytes()),
    )
    .await
    .map_err(call_error)?;
    let joined: TogetherJoined =
        serde_json::from_slice(&bytes).map_err(|e| ApiError::Internal(e.into()))?;
    Ok(joined.group)
}

async fn open_link(state: &AppState, id: i64) -> Result<Link, ApiError> {
    crate::linked::link(state, id)
        .await?
        .filter(|l| l.status != "removed")
        .ok_or(ApiError::NotFound)
}

/// Puts this device among the relayed members of `code` on `link`, relaying the group's changes
/// to them while any are left.
fn relay(state: &AppState, code: &str, link: i64, session: i64) {
    let first = {
        let mut remote = REMOTE.lock().expect("remote lock");
        let entry = remote.entry(code.to_owned()).or_insert(Remote {
            link,
            sessions: Vec::new(),
        });
        if !entry.sessions.contains(&session) {
            entry.sessions.push(session);
        }
        entry.sessions.len() == 1
    };
    if !first {
        return;
    }
    let (state, code) = (state.clone(), code.to_owned());
    tokio::spawn(async move {
        let mut since = 0;
        let mut failures = 0;
        loop {
            let sessions = match REMOTE.lock().expect("remote lock").get(&code) {
                Some(r) if !r.sessions.is_empty() => r.sessions.clone(),
                _ => break,
            };
            let Ok(link) = open_link(&state, link).await else {
                break;
            };
            let path = format!("/api/v1/together/{code}/wait?since={since}");
            match crate::linked::send(
                &state,
                &link.server_key,
                Method::GET,
                &path,
                Some(&link.token),
                None,
            )
            .await
            {
                Ok(bytes) => {
                    failures = 0;
                    let Ok(view) = serde_json::from_slice::<GroupView>(&bytes) else {
                        continue;
                    };
                    if view.version > since {
                        since = view.version;
                        let view = translated(&state, link.id, view).await;
                        state.events.publish_to(&sessions, "together", json!(view));
                    }
                }
                Err(CallError::Refused(StatusCode::NOT_FOUND, _)) => {
                    state
                        .events
                        .publish_to(&sessions, "together.ended", json!({ "code": code }));
                    break;
                }
                Err(_) => {
                    failures += 1;
                    if failures > 30 {
                        state.events.publish_to(
                            &sessions,
                            "together.ended",
                            json!({ "code": code }),
                        );
                        break;
                    }
                    tokio::time::sleep(Duration::from_secs(3)).await;
                }
            }
        }
        REMOTE.lock().expect("remote lock").remove(&code);
    });
}

fn unrelay(code: &str, session: i64) {
    if let Some(remote) = REMOTE.lock().expect("remote lock").get_mut(code) {
        remote.sessions.retain(|s| *s != session);
    }
}

/// Which server group `code` is on: here, a linked one this device is in, or (`search`) any
/// active link that has it.
async fn where_is(state: &AppState, code: &str) -> Result<Option<Link>, ApiError> {
    if state.together.get(code).is_some() {
        return Ok(None);
    }
    match remote_link(code) {
        Some(link) => Ok(Some(open_link(state, link).await?)),
        None => Err(ApiError::NotFound),
    }
}

// Handlers.

#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct StartTogether {
    /// The title (a movie or an episode) everyone plays.
    pub item_id: i64,
    /// Where it starts, in seconds.
    #[serde(default)]
    pub position: f64,
    /// A linked server's member (link accounts only).
    #[serde(rename = "as")]
    pub guest: Option<Guest>,
}

#[utoipa::path(
    operation_id = "start_together",
    post,
    path = "/together",
    tag = "playback",
    request_body = StartTogether,
    responses((status = 200, body = TogetherJoined), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem))
)]
pub async fn start(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<StartTogether>,
) -> Result<Json<TogetherJoined>, ApiError> {
    let item = visible_item(&state, &current, body.item_id).await?;
    if !matches!(
        item.kind,
        crate::library::ItemKind::Movie
            | crate::library::ItemKind::Episode
            | crate::library::ItemKind::Video
    ) {
        return Err(ApiError::BadRequest(
            "Watch together plays a film, an episode or a video.".into(),
        ));
    }
    if !body.position.is_finite() {
        return Err(ApiError::BadRequest(
            "position is a number of seconds".into(),
        ));
    }
    // A linked server's title: the group is on that server.
    let linked: Option<(Option<i64>, Option<i64>)> =
        sqlx::query_as("SELECT link_id, link_remote_id FROM items WHERE id = ?")
            .bind(item.id)
            .fetch_optional(&state.db)
            .await?;
    if let Some((Some(link), Some(remote))) = linked {
        let link = open_link(&state, link).await?;
        let body =
            json!({ "item_id": remote, "position": body.position, "as": guest(&state, &current) });
        let group = forward(&state, &link, Method::POST, "/together", body).await?;
        relay(&state, &group.code, link.id, current.session_id);
        let group = translated(&state, link.id, group).await;
        return Ok(Json(TogetherJoined {
            group,
            me: format!("s{}", current.session_id),
        }));
    }
    let (who, name) = who(&state, &current, body.guest.as_ref()).await?;
    let group = state
        .together
        .start(who.clone(), name, item.id, item.title, body.position);
    Ok(Json(TogetherJoined {
        me: who.key(),
        group,
    }))
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct JoinTogether {
    pub code: String,
    #[serde(rename = "as")]
    pub guest: Option<Guest>,
}

#[utoipa::path(
    operation_id = "join_together",
    post,
    path = "/together/join",
    tag = "playback",
    request_body = JoinTogether,
    responses((status = 200, body = TogetherJoined), (status = 404, body = crate::error::Problem), (status = 409, body = crate::error::Problem))
)]
pub async fn join(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<JoinTogether>,
) -> Result<Json<TogetherJoined>, ApiError> {
    let code = body.code.trim().to_uppercase();
    if let Some(item) = state.together.item(&code) {
        visible_item(&state, &current, item).await?;
        let (who, name) = who(&state, &current, body.guest.as_ref()).await?;
        let group = state
            .together
            .join(&code, who.clone(), name)
            .map_err(refused)?;
        tell(&state, &code, &group);
        return Ok(Json(TogetherJoined {
            me: who.key(),
            group,
        }));
    }
    // Not here: on a linked server, which says whether this server may see its title.
    let links: Vec<i64> = match remote_link(&code) {
        Some(link) => vec![link],
        None => {
            sqlx::query_scalar("SELECT id FROM links WHERE status != 'removed' ORDER BY id")
                .fetch_all(&state.db)
                .await?
        }
    };
    for id in links {
        let Ok(link) = open_link(&state, id).await else {
            continue;
        };
        let body = json!({ "code": code, "as": guest(&state, &current) });
        match forward(&state, &link, Method::POST, "/together/join", body).await {
            Ok(group) => {
                relay(&state, &code, link.id, current.session_id);
                let group = translated(&state, link.id, group).await;
                return Ok(Json(TogetherJoined {
                    group,
                    me: format!("s{}", current.session_id),
                }));
            }
            Err(ApiError::NotFound) => continue,
            Err(e) => return Err(e),
        }
    }
    Err(ApiError::Rejected(
        StatusCode::NOT_FOUND,
        "No group has this code: check it with whoever started it.".into(),
    ))
}

#[derive(Debug, Default, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct TogetherChange {
    /// Playing (true) or paused, at `position` (seconds).
    pub playing: Option<bool>,
    pub position: Option<f64>,
    /// The caller is buffering (everyone waits), or ready again.
    pub buffering: Option<bool>,
    #[serde(rename = "as")]
    pub guest: Option<Guest>,
}

#[utoipa::path(
    operation_id = "change_together",
    post,
    path = "/together/{code}",
    tag = "playback",
    params(("code" = String, Path, description = "The group's code")),
    request_body = TogetherChange,
    responses((status = 200, body = TogetherJoined), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem))
)]
pub async fn change(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(code): ApiPath<String>,
    ApiJson(body): ApiJson<TogetherChange>,
) -> Result<Json<TogetherJoined>, ApiError> {
    if body.position.is_some_and(|p| !p.is_finite()) {
        return Err(ApiError::BadRequest(
            "position is a number of seconds".into(),
        ));
    }
    if let Some(link) = where_is(&state, &code).await? {
        let forwarded = json!({ "playing": body.playing, "position": body.position, "buffering": body.buffering, "as": guest(&state, &current) });
        let group = forward(
            &state,
            &link,
            Method::POST,
            &format!("/together/{code}"),
            forwarded,
        )
        .await?;
        let group = translated(&state, link.id, group).await;
        return Ok(Json(TogetherJoined {
            group,
            me: format!("s{}", current.session_id),
        }));
    }
    let (who, _) = who(&state, &current, body.guest.as_ref()).await?;
    let mut group = None;
    if let Some(buffering) = body.buffering {
        group = Some(
            state
                .together
                .buffering(&code, &who, buffering)
                .map_err(refused)?,
        );
    }
    if let Some(playing) = body.playing {
        let position = body
            .position
            .ok_or_else(|| ApiError::BadRequest("playing comes with a position".into()))?;
        group = Some(
            state
                .together
                .set(&code, &who, playing, position)
                .map_err(refused)?,
        );
    }
    let group = group
        .ok_or_else(|| ApiError::BadRequest("say playing and position, or buffering".into()))?;
    tell(&state, &code, &group);
    Ok(Json(TogetherJoined {
        me: who.key(),
        group,
    }))
}

#[derive(Debug, Default, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct LeaveTogether {
    #[serde(rename = "as")]
    pub guest: Option<Guest>,
}

#[utoipa::path(
    operation_id = "leave_together",
    post,
    path = "/together/{code}/leave",
    tag = "playback",
    params(("code" = String, Path, description = "The group's code")),
    request_body = LeaveTogether,
    responses((status = 204), (status = 404, body = crate::error::Problem))
)]
pub async fn leave(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(code): ApiPath<String>,
    ApiJson(body): ApiJson<LeaveTogether>,
) -> Result<StatusCode, ApiError> {
    if let Some(link) = where_is(&state, &code).await? {
        unrelay(&code, current.session_id);
        let path = format!("/api/v1/together/{code}/leave");
        let body = json!({ "as": guest(&state, &current) })
            .to_string()
            .into_bytes();
        // Gone already there: left all the same.
        match crate::linked::send(
            &state,
            &link.server_key,
            Method::POST,
            &path,
            Some(&link.token),
            Some(body),
        )
        .await
        {
            Ok(_) | Err(CallError::Refused(StatusCode::NOT_FOUND, _)) => {
                return Ok(StatusCode::NO_CONTENT);
            }
            Err(e) => return Err(call_error(e)),
        }
    }
    let (who, _) = who(&state, &current, body.guest.as_ref()).await?;
    let sessions = state.together.sessions(&code);
    match state.together.leave(&code, &who) {
        Some(group) if !group.members.is_empty() => tell(&state, &code, &group),
        Some(_) => state
            .events
            .publish_to(&sessions, "together.ended", json!({ "code": code })),
        None => return Err(ApiError::NotFound),
    }
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    operation_id = "get_together",
    get,
    path = "/together/{code}",
    tag = "playback",
    params(("code" = String, Path, description = "The group's code")),
    responses((status = 200, body = GroupView), (status = 404, body = crate::error::Problem))
)]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(code): ApiPath<String>,
) -> Result<Json<GroupView>, ApiError> {
    if let Some(link) = where_is(&state, &code).await? {
        let bytes = crate::linked::send(
            &state,
            &link.server_key,
            Method::GET,
            &format!("/api/v1/together/{code}"),
            Some(&link.token),
            None,
        )
        .await
        .map_err(call_error)?;
        let view: GroupView =
            serde_json::from_slice(&bytes).map_err(|e| ApiError::Internal(e.into()))?;
        return Ok(Json(translated(&state, link.id, view).await));
    }
    let view = state.together.get(&code).ok_or(ApiError::NotFound)?;
    visible_item(&state, &current, view.item_id).await?;
    Ok(Json(view))
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct Since {
    /// The version the caller has.
    pub since: u64,
}

/// For linked servers relaying a group: it once its version passes `since`, or as it is after 20 s.
#[utoipa::path(
    operation_id = "wait_together",
    get,
    path = "/together/{code}/wait",
    tag = "playback",
    params(("code" = String, Path, description = "The group's code"), Since),
    responses((status = 200, body = GroupView), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem))
)]
pub async fn wait(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(code): ApiPath<String>,
    Query(since): Query<Since>,
) -> Result<Json<GroupView>, ApiError> {
    let linked: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM server_links WHERE user_id = ?)")
            .bind(current.user.id)
            .fetch_one(&state.db)
            .await?;
    if !linked {
        return Err(ApiError::Forbidden);
    }
    let view = state
        .together
        .wait(&code, since.since, WAIT)
        .await
        .ok_or(ApiError::NotFound)?;
    Ok(Json(view))
}

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct Invitee {
    pub id: i64,
    pub name: String,
}

/// People of this server who can be invited (everyone but the caller and link accounts).
#[utoipa::path(
    operation_id = "together_invitees",
    get,
    path = "/together/invitees",
    tag = "playback",
    responses((status = 200, body = [Invitee]))
)]
pub async fn invitees(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<Invitee>>, ApiError> {
    let people = sqlx::query_as(
        "SELECT id, coalesce(nullif(display_name, ''), username) AS name FROM users
         WHERE id != ? AND kind = 'local' AND id NOT IN (SELECT user_id FROM server_links) ORDER BY name COLLATE NOCASE",
    )
    .bind(current.user.id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(people))
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct InviteTogether {
    pub user_id: i64,
}

/// Asks someone of this server to join: their open apps get `together.invite`
/// (`{code, item_id, title, from}`).
#[utoipa::path(
    operation_id = "invite_together",
    post,
    path = "/together/{code}/invite",
    tag = "playback",
    params(("code" = String, Path, description = "The group's code")),
    request_body = InviteTogether,
    responses((status = 204), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem), (status = 409, body = crate::error::Problem))
)]
pub async fn invite(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(code): ApiPath<String>,
    ApiJson(body): ApiJson<InviteTogether>,
) -> Result<StatusCode, ApiError> {
    let me = format!("s{}", current.session_id);
    let group = match where_is(&state, &code).await? {
        None => state.together.get(&code).ok_or(ApiError::NotFound)?,
        Some(link) => {
            let bytes = crate::linked::send(
                &state,
                &link.server_key,
                Method::GET,
                &format!("/api/v1/together/{code}"),
                Some(&link.token),
                None,
            )
            .await
            .map_err(call_error)?;
            translated(
                &state,
                link.id,
                serde_json::from_slice(&bytes).map_err(|e| ApiError::Internal(e.into()))?,
            )
            .await
        }
    };
    if !group.members.iter().any(|m| m.key == me) {
        return Err(refused(Refused::NotMember));
    }
    let sessions: Vec<i64> = sqlx::query_scalar(
        "SELECT s.id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.user_id = ? AND u.kind = 'local'",
    )
    .bind(body.user_id)
    .fetch_all(&state.db)
    .await?;
    let open: Vec<i64> = sessions
        .into_iter()
        .filter(|s| state.events.is_open(*s))
        .collect();
    if open.is_empty() {
        return Err(ApiError::Conflict(
            "They have no Lithium app open right now: send them the code.".into(),
        ));
    }
    let invite = json!({ "code": code, "item_id": group.item_id, "title": group.title, "from": current.user.display_name });
    state.events.publish_to(&open, "together.invite", invite);
    Ok(StatusCode::NO_CONTENT)
}
