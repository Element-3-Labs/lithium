//! The signed-in person's listening histories (see `crate::scrobble`): link ListenBrainz with
//! a token or Last.fm by approving Lithium there, turn one off, remove it, import past plays.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::{CurrentUser, UserKind};
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::scrobble::{self, Service, lastfm, listenbrainz};

#[derive(Debug, Serialize, ToSchema)]
pub struct Scrobblers {
    /// Whether Last.fm can be linked (the server has a Last.fm API key).
    pub lastfm_available: bool,
    /// The linked services.
    pub linked: Vec<Scrobbler>,
}

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct Scrobbler {
    /// `listenbrainz` or `lastfm`.
    pub kind: String,
    /// The account name there.
    pub name: String,
    pub enabled: bool,
    pub last_error: Option<String>,
    /// When a play was last taken (ISO 8601, UTC).
    pub last_ok_at: Option<String>,
    /// A past plays import is running.
    pub importing: bool,
    pub imported_at: Option<String>,
    /// Plays the last import added, and listens of tracks that aren't in the library.
    pub import_added: Option<i64>,
    pub import_missing: Option<i64>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct ScrobblerLink {
    /// ListenBrainz: the user token from listenbrainz.org/settings; Last.fm: the token approved.
    pub token: String,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct LastfmApproval {
    /// Open this page to approve Lithium, then link Last.fm with `token`.
    pub url: String,
    pub token: String,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct ScrobblerUpdate {
    pub enabled: bool,
}

/// Listening histories are linked from a signed-in app, for an account of this server.
fn own_account(current: &CurrentUser) -> Result<(), ApiError> {
    if current.scope.is_some() {
        return Err(ApiError::Rejected(
            StatusCode::FORBIDDEN,
            "listening histories are linked from a signed-in app, not with a token".into(),
        ));
    }
    if current.user.kind == UserKind::Remote {
        return Err(ApiError::Rejected(
            StatusCode::FORBIDDEN,
            "link your listening history on your own server".into(),
        ));
    }
    Ok(())
}

/// The service didn't answer as it should.
fn unreachable(e: anyhow::Error) -> ApiError {
    ApiError::Rejected(StatusCode::BAD_GATEWAY, format!("{e:#}"))
}

fn service(kind: &str) -> Result<Service, ApiError> {
    Service::parse(kind).ok_or(ApiError::NotFound)
}

async fn read(state: &AppState, current: &CurrentUser) -> Result<Scrobblers, ApiError> {
    let linked = sqlx::query_as(
        "SELECT kind, name, enabled, last_error, last_ok_at, importing, imported_at,
            import_added, import_missing
         FROM user_scrobblers WHERE user_id = ? ORDER BY kind DESC",
    )
    .bind(current.user.id)
    .fetch_all(&state.db)
    .await?;
    Ok(Scrobblers {
        lastfm_available: lastfm::keys(&state.db).await?.is_some(),
        linked,
    })
}

async fn save(
    state: &AppState,
    current: &CurrentUser,
    service: Service,
    name: &str,
    secret: &str,
) -> Result<(), ApiError> {
    let sealed = state
        .shares
        .secrets
        .seal(secret)
        .map_err(anyhow::Error::from)?;
    sqlx::query(
        "INSERT INTO user_scrobblers (user_id, kind, name, secret) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, kind) DO UPDATE SET name = excluded.name,
            secret = excluded.secret, enabled = 1, last_error = NULL",
    )
    .bind(current.user.id)
    .bind(service.key())
    .bind(name)
    .bind(sealed)
    .execute(&state.db)
    .await?;
    Ok(())
}

/// The services the person linked, and whether Last.fm can be linked.
#[utoipa::path(operation_id = "get_scrobblers", get, path = "/me/scrobblers", tag = "me",
    responses((status = 200, body = Scrobblers)))]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Scrobblers>, ApiError> {
    Ok(Json(read(&state, &current).await?))
}

/// Starts linking Last.fm: the page where the person approves Lithium, and its token.
#[utoipa::path(operation_id = "start_lastfm", post, path = "/me/scrobblers/lastfm/approval", tag = "me",
    responses((status = 200, body = LastfmApproval), (status = 403, body = crate::error::Problem),
        (status = 409, body = crate::error::Problem)))]
pub async fn start_lastfm(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<LastfmApproval>, ApiError> {
    own_account(&current)?;
    let keys = lastfm_keys(&state).await?;
    let http = &state.metadata.http;
    let token = lastfm::token(http, &keys).await.map_err(unreachable)?;
    Ok(Json(LastfmApproval {
        url: lastfm::approve_url(http, &keys, &token)?,
        token,
    }))
}

async fn lastfm_keys(state: &AppState) -> Result<lastfm::Keys, ApiError> {
    lastfm::keys(&state.db).await?.ok_or_else(|| {
        ApiError::Conflict(
            "Last.fm needs an API key: an admin can add one in Posters and info".into(),
        )
    })
}

/// Links a service: ListenBrainz with the person's user token, once ListenBrainz accepts it;
/// Last.fm with the token they approved there (`409` while they haven't).
#[utoipa::path(operation_id = "link_scrobbler", put, path = "/me/scrobblers/{kind}", tag = "me",
    params(("kind" = String, Path, description = "`listenbrainz` or `lastfm`")),
    request_body = ScrobblerLink,
    responses((status = 200, body = Scrobblers), (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem),
        (status = 409, body = crate::error::Problem)))]
pub async fn link(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(kind): ApiPath<String>,
    ApiJson(body): ApiJson<ScrobblerLink>,
) -> Result<Json<Scrobblers>, ApiError> {
    own_account(&current)?;
    let service = service(&kind)?;
    let token = body.token.trim();
    if token.is_empty() || token.len() > 200 {
        return Err(ApiError::BadRequest(format!(
            "paste your {} token",
            service.label()
        )));
    }
    let http = &state.metadata.http;
    let (name, secret) = match service {
        Service::Listenbrainz => {
            let name = listenbrainz::validate(http, token)
                .await
                .map_err(unreachable)?
                .ok_or_else(|| ApiError::BadRequest("ListenBrainz refused this token".into()))?;
            (name, token.to_owned())
        }
        Service::Lastfm => {
            let keys = lastfm_keys(&state).await?;
            lastfm::session(http, &keys, token)
                .await
                .map_err(unreachable)?
                .ok_or_else(|| ApiError::Conflict("not approved on Last.fm yet".into()))?
        }
    };
    save(&state, &current, service, &name, &secret).await?;
    Ok(Json(read(&state, &current).await?))
}

/// Turns sending to a linked service on or off.
#[utoipa::path(operation_id = "update_scrobbler", patch, path = "/me/scrobblers/{kind}", tag = "me",
    params(("kind" = String, Path, description = "`listenbrainz` or `lastfm`")),
    request_body = ScrobblerUpdate,
    responses((status = 200, body = Scrobblers), (status = 404, body = crate::error::Problem)))]
pub async fn update(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(kind): ApiPath<String>,
    ApiJson(body): ApiJson<ScrobblerUpdate>,
) -> Result<Json<Scrobblers>, ApiError> {
    own_account(&current)?;
    let changed =
        sqlx::query("UPDATE user_scrobblers SET enabled = ? WHERE user_id = ? AND kind = ?")
            .bind(body.enabled)
            .bind(current.user.id)
            .bind(service(&kind)?.key())
            .execute(&state.db)
            .await?
            .rows_affected();
    if changed == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(Json(read(&state, &current).await?))
}

/// Unlinks a service and drops what was waiting to be sent to it.
#[utoipa::path(operation_id = "delete_scrobbler", delete, path = "/me/scrobblers/{kind}", tag = "me",
    params(("kind" = String, Path, description = "`listenbrainz` or `lastfm`")),
    responses((status = 204), (status = 404, body = crate::error::Problem)))]
pub async fn delete(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(kind): ApiPath<String>,
) -> Result<StatusCode, ApiError> {
    own_account(&current)?;
    let service = service(&kind)?;
    for table in ["user_scrobblers", "scrobble_queue"] {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "DELETE FROM {table} WHERE user_id = ? AND kind = ?"
        )))
        .bind(current.user.id)
        .bind(service.key())
        .execute(&state.db)
        .await?;
    }
    Ok(StatusCode::NO_CONTENT)
}

/// Starts importing the person's past plays from a linked service (Last.fm: and loved tracks
/// into Favorites); the link shows it running, then what it did.
#[utoipa::path(operation_id = "import_scrobbles", post, path = "/me/scrobblers/{kind}/import", tag = "me",
    params(("kind" = String, Path, description = "`listenbrainz` or `lastfm`")),
    responses((status = 202, body = Scrobblers), (status = 404, body = crate::error::Problem),
        (status = 409, body = crate::error::Problem)))]
pub async fn import(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(kind): ApiPath<String>,
) -> Result<(StatusCode, Json<Scrobblers>), ApiError> {
    own_account(&current)?;
    let service = service(&kind)?;
    let started = sqlx::query(
        "UPDATE user_scrobblers SET importing = 1 WHERE user_id = ? AND kind = ? AND importing = 0",
    )
    .bind(current.user.id)
    .bind(service.key())
    .execute(&state.db)
    .await?
    .rows_affected();
    if started == 0 {
        let linked: Option<bool> = sqlx::query_scalar(
            "SELECT importing FROM user_scrobblers WHERE user_id = ? AND kind = ?",
        )
        .bind(current.user.id)
        .bind(service.key())
        .fetch_optional(&state.db)
        .await?;
        return Err(match linked {
            Some(_) => ApiError::Conflict("an import is already running".into()),
            None => ApiError::NotFound,
        });
    }
    let (background, user) = (state.clone(), current.clone());
    tokio::spawn(async move {
        if let Err(e) = scrobble::import(&background, &user, service).await {
            tracing::warn!(
                service = service.key(),
                error = format!("{e:#}"),
                "past plays not imported"
            );
        }
    });
    Ok((StatusCode::ACCEPTED, Json(read(&state, &current).await?)))
}
