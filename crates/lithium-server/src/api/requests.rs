//! Requests: people ask for a movie, show, album or artist; an admin accepts (the title becomes
//! wanted, the artist followed for their albums) or refuses.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::acquire::monitor::Job;
use crate::api::monitoring::follow_artist;
use crate::api::session::is_unique_violation;
use crate::api::wanted::{self, check_kind, provider, provider_error};
use crate::auth::Admin;
use crate::auth::{CurrentUser, NOW, RequestPermission};
use crate::error::{ApiError, ApiJson, ApiPath, ApiQuery};
use crate::library::item_visible;
use crate::metadata::{Matched, musicbrainz};

const MAX_MESSAGE: usize = 1000;
const MAX_REASON: usize = 500;

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct CandidateQuery {
    /// `movie`, `show`, `album` or `artist`.
    pub kind: String,
    pub q: String,
}

/// A title someone can ask for, with what this server already knows of it.
#[derive(Debug, Serialize, ToSchema)]
pub struct RequestCandidate {
    pub provider_id: String,
    pub title: String,
    pub artist: Option<String>,
    pub year: Option<i64>,
    pub overview: Option<String>,
    pub poster_url: Option<String>,
    /// The library item, when it is already here and the caller can see it.
    pub item_id: Option<i64>,
    /// Already on the wanted list (coming soon), or an artist already followed.
    pub wanted: bool,
    /// The caller's own open request for it.
    pub request_id: Option<i64>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct NewRequest {
    /// `movie`, `show`, `album` or `artist`.
    pub kind: String,
    /// TMDB id (movies), TVmaze id (shows), MusicBrainz release-group id (albums) or artist id (artists).
    pub provider_id: String,
    /// Optional note for the admins, up to 1000 characters.
    pub message: Option<String>,
}

/// Where a request is: waiting, refused, or accepted and then downloading and available.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(rename_all = "lowercase")]
pub enum RequestState {
    Pending,
    Refused,
    Accepted,
    Downloading,
    Available,
}

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct TitleRequest {
    pub id: i64,
    pub user_id: i64,
    /// The requester's display name.
    pub user_name: String,
    pub user_avatar_url: Option<String>,
    /// `movie`, `show`, `album` or `artist`.
    pub kind: String,
    pub provider_id: String,
    pub title: String,
    pub year: Option<i64>,
    pub artist: Option<String>,
    pub poster_url: Option<String>,
    pub message: Option<String>,
    pub state: RequestState,
    /// Why it was refused.
    pub reason: Option<String>,
    pub wanted_id: Option<i64>,
    /// The library item once it's here and the caller can see it.
    pub item_id: Option<i64>,
    pub created_at: String,
    pub decided_at: Option<String>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct ListQuery {
    /// `mine` (default) or `all` (admins).
    pub scope: Option<String>,
    /// Only requests in this state of the decision: `pending`, `accepted` or `refused`.
    pub status: Option<String>,
}

#[derive(Debug, Default, Deserialize, ToSchema)]
pub struct AcceptRequest {
    /// Default: the first library of the title's kind.
    pub library_id: Option<i64>,
    /// Default: the library's profile.
    pub quality_profile_id: Option<i64>,
    /// `all` (default), `future` (shows, artists: what comes out from now on) or `none` (not artists).
    pub monitor: Option<String>,
}

#[derive(Debug, Default, Deserialize, ToSchema)]
pub struct RefuseRequest {
    /// Shown to the requester, up to 500 characters.
    pub reason: Option<String>,
}

/// SQL: the library item a request (alias `r`) is about, among those `visible` allows.
fn item_of(visible: &str) -> String {
    format!(
        "(SELECT i.id FROM items i WHERE i.kind = r.kind
            AND json_extract(i.external_ids, '$.' || r.provider) = r.provider_id AND {visible}
          ORDER BY i.id LIMIT 1)"
    )
}

/// `SELECT` of [`TitleRequest`] rows as `current` sees them; conditions go in `rest`.
fn request_select(current: &CurrentUser, rest: &str) -> String {
    let visible = item_of(&item_visible("i", current));
    let anywhere = item_of("1");
    format!(
        "SELECT r.id, r.user_id, u.display_name AS user_name,
            COALESCE((SELECT '/api/v1/users/' || a.user_id || '/avatar?v=' || a.version
             FROM user_avatars a WHERE a.user_id = u.id),
             CASE WHEN u.email IS NOT NULL THEN '/api/v1/users/' || u.id || '/avatar?v=gravatar' END) AS user_avatar_url,
            r.kind, r.provider_id, r.title, r.year, r.artist, r.poster_url, r.message,
            CASE WHEN r.status != 'accepted' THEN r.status
                 WHEN {anywhere} IS NOT NULL THEN 'available'
                 WHEN EXISTS (SELECT 1 FROM downloads d WHERE d.wanted_id = r.wanted_id
                              AND d.state != 'failed' AND d.imported_at IS NULL) THEN 'downloading'
                 ELSE 'accepted' END AS state,
            r.reason, r.wanted_id, {visible} AS item_id, r.created_at, r.decided_at
         FROM requests r JOIN users u ON u.id = r.user_id {rest}"
    )
}

async fn find(state: &AppState, current: &CurrentUser, id: i64) -> Result<TitleRequest, ApiError> {
    sqlx::query_as(sqlx::AssertSqlSafe(request_select(
        current,
        "WHERE r.id = ?",
    )))
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)
}

/// Admins always may; others as their account says.
fn permission(current: &CurrentUser) -> RequestPermission {
    if current.is_admin() {
        RequestPermission::Auto
    } else {
        current.user.requests
    }
}

fn require_requests(current: &CurrentUser) -> Result<(), ApiError> {
    if permission(current) == RequestPermission::None {
        return Err(ApiError::Rejected(
            StatusCode::FORBIDDEN,
            "you can't ask for titles on this server".into(),
        ));
    }
    Ok(())
}

fn check_request_kind(kind: &str) -> Result<(), ApiError> {
    if kind == "artist" {
        return Ok(());
    }
    check_kind(kind)
        .map_err(|_| ApiError::BadRequest("kind must be movie, show, album or artist".into()))
}

/// The title or artist a request names, from its provider.
async fn named(state: &AppState, kind: &str, provider_id: &str) -> Result<Matched, ApiError> {
    if kind != "artist" {
        return Ok(wanted::lookup(state, kind, provider_id).await?.0);
    }
    musicbrainz::artist(&state.metadata.http, provider_id)
        .await
        .map_err(provider_error)?
        .ok_or_else(|| ApiError::BadRequest("the provider has no artist with this id".into()))
}

/// The followed artist with this MusicBrainz id.
async fn followed(state: &AppState, mbid: &str) -> Result<Option<i64>, ApiError> {
    Ok(
        sqlx::query_scalar("SELECT id FROM monitored_artists WHERE mbid = ?")
            .bind(mbid)
            .fetch_optional(&state.db)
            .await?,
    )
}

fn changed(state: &AppState, id: i64) {
    state
        .events
        .publish("request.changed", serde_json::json!({ "id": id }));
}

async fn wanted_id(
    state: &AppState,
    kind: &str,
    provider_id: &str,
) -> Result<Option<i64>, ApiError> {
    Ok(sqlx::query_scalar(
        "SELECT id FROM wanted WHERE kind = ? AND provider = ? AND provider_id = ?",
    )
    .bind(kind)
    .bind(provider(kind))
    .bind(provider_id)
    .fetch_optional(&state.db)
    .await?)
}

/// Movies, shows or albums to ask for, each saying whether it's here, coming, or already asked for.
#[utoipa::path(operation_id = "request_candidates", get, path = "/requests/search", tag = "requests", params(CandidateQuery),
    responses((status = 200, body = Vec<RequestCandidate>), (status = 400, body = crate::error::Problem),
              (status = 403, body = crate::error::Problem), (status = 502, body = crate::error::Problem)))]
pub async fn search(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<CandidateQuery>,
) -> Result<Json<Vec<RequestCandidate>>, ApiError> {
    require_requests(&current)?;
    check_request_kind(&query.kind)?;
    let found = if query.kind == "artist" {
        wanted::search_artists(&state, &query.q).await?
    } else {
        wanted::search_titles(&state, &query.kind, &query.q).await?
    };
    let mut out = Vec::with_capacity(found.len());
    let provider = provider(&query.kind);
    for d in found {
        let item_id: Option<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT i.id FROM items i WHERE i.kind = ? AND json_extract(i.external_ids, '$.' || ?) = ? AND {}
             ORDER BY i.id LIMIT 1",
            item_visible("i", &current)
        )))
        .bind(&query.kind)
        .bind(provider)
        .bind(&d.provider_id)
        .fetch_optional(&state.db)
        .await?;
        let request_id: Option<i64> = sqlx::query_scalar(
            "SELECT id FROM requests WHERE user_id = ? AND kind = ? AND provider_id = ? AND status = 'pending'",
        )
        .bind(current.user.id)
        .bind(&query.kind)
        .bind(&d.provider_id)
        .fetch_optional(&state.db)
        .await?;
        out.push(RequestCandidate {
            provider_id: d.provider_id,
            title: d.title,
            artist: d.artist,
            year: d.year,
            overview: d.overview,
            poster_url: d.poster_url,
            item_id,
            wanted: d.wanted_id.is_some(),
            request_id,
        });
    }
    Ok(Json(out))
}

/// Asks for a title. It waits for an admin, or is accepted at once for admins, people allowed to
/// add directly, and titles already on the wanted list.
#[utoipa::path(operation_id = "create_request", post, path = "/requests", tag = "requests", request_body = NewRequest,
    responses(
        (status = 201, body = TitleRequest),
        (status = 400, body = crate::error::Problem),
        (status = 403, description = "Not allowed to ask", body = crate::error::Problem),
        (status = 409, description = "Already here, or already asked for", body = crate::error::Problem),
        (status = 502, body = crate::error::Problem),
    ))]
pub async fn create(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<NewRequest>,
) -> Result<(StatusCode, Json<TitleRequest>), ApiError> {
    require_requests(&current)?;
    check_request_kind(&body.kind)?;
    let provider_id = body.provider_id.trim();
    if provider_id.is_empty() {
        return Err(ApiError::BadRequest("provider_id is required".into()));
    }
    let message = body
        .message
        .as_deref()
        .map(str::trim)
        .filter(|m| !m.is_empty());
    if message.is_some_and(|m| m.chars().count() > MAX_MESSAGE) {
        return Err(ApiError::BadRequest(format!(
            "the message is limited to {MAX_MESSAGE} characters"
        )));
    }
    let here: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT EXISTS (SELECT 1 FROM items i WHERE i.kind = ? AND json_extract(i.external_ids, '$.' || ?) = ? AND {})",
        item_visible("i", &current)
    )))
    .bind(&body.kind)
    .bind(provider(&body.kind))
    .bind(provider_id)
    .fetch_one(&state.db)
    .await?;
    if here {
        return Err(ApiError::Conflict("it's already in your library".into()));
    }
    let matched = named(&state, &body.kind, provider_id).await?;
    let id: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO requests (user_id, kind, provider, provider_id, title, year, artist, poster_url, message, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, {NOW}) RETURNING id"
    )))
    .bind(current.user.id)
    .bind(&body.kind)
    .bind(provider(&body.kind))
    .bind(&matched.provider_id)
    .bind(&matched.title)
    .bind(matched.year)
    .bind(&matched.artist)
    .bind(&matched.poster_url)
    .bind(message)
    .fetch_one(&state.db)
    .await
    .map_err(|e| {
        if is_unique_violation(&e) {
            ApiError::Conflict("you already asked for it".into())
        } else {
            e.into()
        }
    })?;

    if body.kind == "artist" {
        if followed(&state, &matched.provider_id).await?.is_some() {
            mark_accepted(&state, id, None, None).await?;
        } else if permission(&current) == RequestPermission::Auto
            && let Some(library) = default_library(&state, "artist").await?
        {
            follow_artist(
                &state,
                &matched.provider_id,
                &matched.title,
                library,
                "all",
                None,
            )
            .await?;
            mark_accepted(&state, id, None, Some(current.user.id)).await?;
        }
    } else if let Some(wanted) = wanted_id(&state, &body.kind, &matched.provider_id).await? {
        mark_accepted(&state, id, Some(wanted), None).await?;
    } else if permission(&current) == RequestPermission::Auto {
        // Without a library of that kind it waits for an admin, who can add one first.
        if let Some(library) = default_library(&state, &body.kind).await? {
            let wanted = wanted::create_entry(
                &state,
                &body.kind,
                &matched.provider_id,
                library,
                "all",
                None,
            )
            .await?;
            state.monitor.request(&state, Job::Entry(wanted));
            mark_accepted(&state, id, Some(wanted), Some(current.user.id)).await?;
        }
    }
    changed(&state, id);
    crate::notify::sources::request_new(&state, id).await;
    Ok((StatusCode::CREATED, Json(find(&state, &current, id).await?)))
}

async fn default_library(state: &AppState, kind: &str) -> Result<Option<i64>, ApiError> {
    let library_kind = match kind {
        "movie" => "movies",
        "album" | "artist" => "music",
        _ => "shows",
    };
    Ok(
        sqlx::query_scalar("SELECT id FROM libraries WHERE kind = ? ORDER BY id LIMIT 1")
            .bind(library_kind)
            .fetch_optional(&state.db)
            .await?,
    )
}

async fn mark_accepted(
    state: &AppState,
    id: i64,
    wanted_id: Option<i64>,
    by: Option<i64>,
) -> Result<(), ApiError> {
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE requests SET status = 'accepted', wanted_id = ?, decided_by = ?, decided_at = {NOW}, reason = NULL
         WHERE id = ?"
    )))
    .bind(wanted_id)
    .bind(by)
    .bind(id)
    .execute(&state.db)
    .await?;
    Ok(())
}

/// The caller's requests, or everyone's for admins (`scope=all`), open ones first.
#[utoipa::path(operation_id = "list_requests", get, path = "/requests", tag = "requests", params(ListQuery),
    responses((status = 200, body = Vec<TitleRequest>), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<ListQuery>,
) -> Result<Json<Vec<TitleRequest>>, ApiError> {
    let all = match query.scope.as_deref() {
        None | Some("mine") => false,
        Some("all") => {
            current.require_admin()?;
            true
        }
        Some(_) => return Err(ApiError::BadRequest("scope must be mine or all".into())),
    };
    if let Some(status) = &query.status
        && !matches!(status.as_str(), "pending" | "accepted" | "refused")
    {
        return Err(ApiError::BadRequest(
            "status must be pending, accepted or refused".into(),
        ));
    }
    let rows = sqlx::query_as(sqlx::AssertSqlSafe(request_select(
        &current,
        "WHERE (?1 OR r.user_id = ?2) AND (?3 IS NULL OR r.status = ?3)
         ORDER BY r.status != 'pending', coalesce(r.decided_at, r.created_at) DESC, r.id DESC",
    )))
    .bind(all)
    .bind(current.user.id)
    .bind(&query.status)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(rows))
}

async fn pending(state: &AppState, id: i64) -> Result<(String, String), ApiError> {
    let row: Option<(String, String, String)> =
        sqlx::query_as("SELECT kind, provider_id, status FROM requests WHERE id = ?")
            .bind(id)
            .fetch_optional(&state.db)
            .await?;
    match row {
        None => Err(ApiError::NotFound),
        Some((_, _, status)) if status != "pending" => Err(ApiError::Conflict(format!(
            "this request was {status} already"
        ))),
        Some((kind, provider_id, _)) => Ok((kind, provider_id)),
    }
}

/// Accepts a request: the title goes on the wanted list (or joins its entry there) and is searched for.
#[utoipa::path(operation_id = "accept_request", post, path = "/requests/{id}/accept", tag = "requests", request_body = AcceptRequest,
    params(("id" = i64, Path, description = "Request id")),
    responses((status = 200, body = TitleRequest), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem),
              (status = 404, body = crate::error::Problem), (status = 409, body = crate::error::Problem)))]
pub async fn accept(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<AcceptRequest>,
) -> Result<Json<TitleRequest>, ApiError> {
    let (kind, provider_id) = pending(&state, id).await?;
    let library = match body.library_id {
        Some(library) => Some(library),
        None => default_library(&state, &kind).await?,
    };
    let no_library = || {
        ApiError::BadRequest(format!(
            "add a {} library first",
            match kind.as_str() {
                "movie" => "Movies",
                "album" | "artist" => "Music",
                _ => "TV Shows",
            }
        ))
    };
    if kind == "artist" {
        let monitor = body.monitor.as_deref().unwrap_or("all");
        if !matches!(monitor, "all" | "future") {
            return Err(ApiError::BadRequest(
                "an artist's monitor is all or future".into(),
            ));
        }
        if let Some(profile) = body.quality_profile_id {
            crate::api::quality_profiles::find(&state, profile).await?;
        }
        if followed(&state, &provider_id).await?.is_none() {
            let name: String = sqlx::query_scalar("SELECT title FROM requests WHERE id = ?")
                .bind(id)
                .fetch_one(&state.db)
                .await?;
            follow_artist(
                &state,
                &provider_id,
                &name,
                library.ok_or_else(no_library)?,
                monitor,
                body.quality_profile_id,
            )
            .await?;
        }
        mark_accepted(&state, id, None, Some(current.user.id)).await?;
        changed(&state, id);
        crate::notify::sources::request_decided(&state, id).await;
        return Ok(Json(find(&state, &current, id).await?));
    }
    let wanted = match wanted_id(&state, &kind, &provider_id).await? {
        Some(existing) => existing,
        None => {
            let library = library.ok_or_else(no_library)?;
            let monitor = body.monitor.as_deref().unwrap_or("all");
            let wanted = wanted::create_entry(
                &state,
                &kind,
                &provider_id,
                library,
                monitor,
                body.quality_profile_id,
            )
            .await?;
            if monitor != "none" {
                state.monitor.request(&state, Job::Entry(wanted));
            }
            wanted
        }
    };
    mark_accepted(&state, id, Some(wanted), Some(current.user.id)).await?;
    changed(&state, id);
    crate::notify::sources::request_decided(&state, id).await;
    Ok(Json(find(&state, &current, id).await?))
}

/// Refuses a request, with a reason for the requester.
#[utoipa::path(operation_id = "refuse_request", post, path = "/requests/{id}/refuse", tag = "requests", request_body = RefuseRequest,
    params(("id" = i64, Path, description = "Request id")),
    responses((status = 200, body = TitleRequest), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem),
              (status = 404, body = crate::error::Problem), (status = 409, body = crate::error::Problem)))]
pub async fn refuse(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<RefuseRequest>,
) -> Result<Json<TitleRequest>, ApiError> {
    let reason = body
        .reason
        .as_deref()
        .map(str::trim)
        .filter(|r| !r.is_empty());
    if reason.is_some_and(|r| r.chars().count() > MAX_REASON) {
        return Err(ApiError::BadRequest(format!(
            "the reason is limited to {MAX_REASON} characters"
        )));
    }
    pending(&state, id).await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE requests SET status = 'refused', reason = ?, decided_by = ?, decided_at = {NOW} WHERE id = ?"
    )))
    .bind(reason)
    .bind(current.user.id)
    .bind(id)
    .execute(&state.db)
    .await?;
    changed(&state, id);
    crate::notify::sources::request_decided(&state, id).await;
    Ok(Json(find(&state, &current, id).await?))
}

/// Withdraws a request: the requester's own while it waits, or any for admins. The wanted entry stays.
#[utoipa::path(operation_id = "delete_request", delete, path = "/requests/{id}", tag = "requests",
    params(("id" = i64, Path, description = "Request id")),
    responses((status = 204, description = "Removed"), (status = 404, body = crate::error::Problem), (status = 409, body = crate::error::Problem)))]
pub async fn remove(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    let row: Option<(i64, String)> =
        sqlx::query_as("SELECT user_id, status FROM requests WHERE id = ?")
            .bind(id)
            .fetch_optional(&state.db)
            .await?;
    match row {
        // Someone else's request looks missing.
        Some((owner, _)) if owner != current.user.id && !current.is_admin() => {
            return Err(ApiError::NotFound);
        }
        Some((_, status)) if status != "pending" && !current.is_admin() => {
            return Err(ApiError::Conflict(format!(
                "this request was {status} already"
            )));
        }
        Some(_) => {}
        None => return Err(ApiError::NotFound),
    }
    sqlx::query("DELETE FROM requests WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    changed(&state, id);
    Ok(StatusCode::NO_CONTENT)
}

/// Hides an available request from the requester's "Now available" row.
#[utoipa::path(operation_id = "request_seen", post, path = "/requests/{id}/seen", tag = "requests",
    params(("id" = i64, Path, description = "Request id")),
    responses((status = 204, description = "Hidden"), (status = 404, body = crate::error::Problem)))]
pub async fn seen(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    let updated = sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE requests SET seen_at = coalesce(seen_at, {NOW}) WHERE id = ? AND user_id = ?"
    )))
    .bind(id)
    .bind(current.user.id)
    .execute(&state.db)
    .await?
    .rows_affected();
    if updated == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

/// The caller's accepted requests now in a library they can see and not dismissed, newest first.
pub async fn available(
    state: &AppState,
    current: &CurrentUser,
    limit: i64,
) -> Result<Vec<(i64, i64)>, ApiError> {
    // Home's Now available: what arrived in a folder library.
    let item = item_of(&format!(
        "{} AND {}",
        item_visible("i", current),
        crate::library::own_media("i")
    ));
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT id, item FROM (SELECT r.id, {item} AS item, r.decided_at FROM requests r
           WHERE r.user_id = ? AND r.status = 'accepted' AND r.seen_at IS NULL)
         WHERE item IS NOT NULL ORDER BY decided_at DESC LIMIT ?"
    )))
    .bind(current.user.id)
    .bind(limit)
    .fetch_all(&state.db)
    .await?)
}
