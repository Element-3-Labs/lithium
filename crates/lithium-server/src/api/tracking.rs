//! The signed-in person's watch histories (see `crate::tracking`): link Trakt or Simkl with a
//! device code, or Letterboxd by member name; sync now, turn off, remove; import a Letterboxd
//! export and export watched films for Letterboxd.

use axum::Json;
use axum::body::Bytes;
use axum::extract::rejection::BytesRejection;
use axum::extract::{Query, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::auth::{CurrentUser, UserKind};
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::tracking::{self, DeviceCode, Service, letterboxd, simkl, trakt};

/// A Letterboxd export is a few MB at most.
pub const MAX_EXPORT: usize = 50 * 1024 * 1024;

#[derive(Debug, Serialize, ToSchema)]
pub struct Trackers {
    /// Whether Trakt can be linked (the server has a Trakt app).
    pub trakt_available: bool,
    /// Whether Simkl can be linked (the server has a Simkl app).
    pub simkl_available: bool,
    pub linked: Vec<Tracker>,
}

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct Tracker {
    /// `trakt`, `simkl` or `letterboxd`.
    pub kind: String,
    /// The account name there.
    pub name: String,
    pub enabled: bool,
    /// When the last sync started (ISO 8601, UTC); none before the first.
    pub synced_at: Option<String>,
    pub last_error: Option<String>,
    /// What the last sync added here, and sent there.
    pub sync_added: Option<i64>,
    pub sync_sent: Option<i64>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct TrackerLink {
    /// Trakt: the device code; Simkl: the user code (both from `…/device`, once approved);
    /// Letterboxd: the member name.
    pub code: String,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct TrackerUpdate {
    pub enabled: bool,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct ImportQuery {
    /// The file is a watchlist.csv (its columns are those of watched.csv).
    #[serde(default)]
    pub watchlist: bool,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct LetterboxdImport {
    /// Rows read.
    pub rows: i64,
    /// Watched films, ratings and Later entries added.
    pub added: i64,
    /// Films that aren't in the libraries here.
    pub missing: i64,
}

/// Watch histories are linked from a signed-in app, for an account of this server.
fn own_account(current: &CurrentUser) -> Result<(), ApiError> {
    if current.scope.is_some() {
        return Err(ApiError::Rejected(
            StatusCode::FORBIDDEN,
            "watch histories are linked from a signed-in app, not with a token".into(),
        ));
    }
    if current.user.kind == UserKind::Remote {
        return Err(ApiError::Rejected(
            StatusCode::FORBIDDEN,
            "link your watch history on your own server".into(),
        ));
    }
    Ok(())
}

fn unreachable(e: anyhow::Error) -> ApiError {
    ApiError::Rejected(StatusCode::BAD_GATEWAY, format!("{e:#}"))
}

fn service(kind: &str) -> Result<Service, ApiError> {
    Service::parse(kind).ok_or(ApiError::NotFound)
}

async fn app(state: &AppState, service: Service) -> Result<(String, String), ApiError> {
    tracking::keys(state, service).await?.ok_or_else(|| {
        ApiError::Conflict(format!(
            "{} needs an app key: an admin can add one in Posters and info",
            service.label()
        ))
    })
}

async fn read(state: &AppState, current: &CurrentUser) -> Result<Trackers, ApiError> {
    let linked = sqlx::query_as(
        "SELECT kind, name, enabled, synced_at, last_error, sync_added, sync_sent
         FROM user_trackers WHERE user_id = ? ORDER BY kind",
    )
    .bind(current.user.id)
    .fetch_all(&state.db)
    .await?;
    Ok(Trackers {
        trakt_available: tracking::keys(state, Service::Trakt).await?.is_some(),
        simkl_available: tracking::keys(state, Service::Simkl).await?.is_some(),
        linked,
    })
}

/// The watch histories the person linked, and which can be linked.
#[utoipa::path(operation_id = "get_trackers", get, path = "/me/tracking", tag = "me",
    responses((status = 200, body = Trackers)))]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Trackers>, ApiError> {
    Ok(Json(read(&state, &current).await?))
}

/// Starts linking Trakt or Simkl: a code to type on the service's page, then link with it.
#[utoipa::path(operation_id = "start_tracker", post, path = "/me/tracking/{kind}/device", tag = "me",
    params(("kind" = String, Path, description = "`trakt` or `simkl`")),
    responses((status = 200, body = DeviceCode), (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem), (status = 409, body = crate::error::Problem),
        (status = 502, body = crate::error::Problem)))]
pub async fn device(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(kind): ApiPath<String>,
) -> Result<Json<DeviceCode>, ApiError> {
    own_account(&current)?;
    let service = service(&kind)?;
    let (id, _) = app(&state, service).await?;
    let http = &state.metadata.http;
    let device = match service {
        Service::Trakt => trakt::device(http, &id).await,
        Service::Simkl => simkl::device(http, &id).await,
        Service::Letterboxd => return Err(ApiError::NotFound),
    };
    Ok(Json(device.map_err(unreachable)?))
}

/// Links a service: Trakt or Simkl once the person approved the code (`409` while they
/// haven't), Letterboxd by member name. The first sync starts right away.
#[utoipa::path(operation_id = "link_tracker", put, path = "/me/tracking/{kind}", tag = "me",
    params(("kind" = String, Path, description = "`trakt`, `simkl` or `letterboxd`")),
    request_body = TrackerLink,
    responses((status = 200, body = Trackers), (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem),
        (status = 409, body = crate::error::Problem), (status = 502, body = crate::error::Problem)))]
pub async fn link(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(kind): ApiPath<String>,
    ApiJson(body): ApiJson<TrackerLink>,
) -> Result<Json<Trackers>, ApiError> {
    own_account(&current)?;
    let service = service(&kind)?;
    let code = body.code.trim();
    if code.is_empty() || code.len() > 200 {
        return Err(ApiError::BadRequest("a code or name is needed".into()));
    }
    let http = &state.metadata.http;
    let pending = || ApiError::Conflict(format!("not approved on {} yet", service.label()));
    let (name, secret) = match service {
        Service::Trakt => {
            let (id, secret) = app(&state, service).await?;
            let session = trakt::approved(http, &id, &secret, code)
                .await
                .map_err(unreachable)?
                .ok_or_else(pending)?;
            let name = trakt::username(http, &id, &session.access)
                .await
                .map_err(unreachable)?;
            (name, session.to_string())
        }
        Service::Simkl => {
            let (id, _) = app(&state, service).await?;
            let token = simkl::approved(http, &id, code)
                .await
                .map_err(unreachable)?
                .ok_or_else(pending)?;
            (
                simkl::username(http, &id, &token)
                    .await
                    .map_err(unreachable)?,
                token,
            )
        }
        Service::Letterboxd => {
            if !letterboxd::valid_name(code) {
                return Err(ApiError::BadRequest(
                    "a Letterboxd name has letters, digits and underscores".into(),
                ));
            }
            if !letterboxd::exists(http, code).await.map_err(unreachable)? {
                return Err(ApiError::BadRequest(format!(
                    "no Letterboxd member named {code}"
                )));
            }
            (code.to_owned(), String::new())
        }
    };
    let sealed = if secret.is_empty() {
        String::new()
    } else {
        state
            .shares
            .secrets
            .seal(&secret)
            .map_err(anyhow::Error::from)?
    };
    sqlx::query(
        "INSERT INTO user_trackers (user_id, kind, name, secret) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, kind) DO UPDATE SET name = excluded.name, secret = excluded.secret,
            enabled = 1, last_error = NULL, synced_at = NULL",
    )
    .bind(current.user.id)
    .bind(service.key())
    .bind(&name)
    .bind(sealed)
    .execute(&state.db)
    .await?;
    let (background, user) = (state.clone(), current.user.id);
    tokio::spawn(async move {
        let _ = tracking::sync(&background, user, service).await;
    });
    Ok(Json(read(&state, &current).await?))
}

/// Turns syncing with a linked service on or off.
#[utoipa::path(operation_id = "update_tracker", patch, path = "/me/tracking/{kind}", tag = "me",
    params(("kind" = String, Path, description = "`trakt`, `simkl` or `letterboxd`")),
    request_body = TrackerUpdate,
    responses((status = 200, body = Trackers), (status = 404, body = crate::error::Problem)))]
pub async fn update(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(kind): ApiPath<String>,
    ApiJson(body): ApiJson<TrackerUpdate>,
) -> Result<Json<Trackers>, ApiError> {
    own_account(&current)?;
    let changed =
        sqlx::query("UPDATE user_trackers SET enabled = ? WHERE user_id = ? AND kind = ?")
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

/// Unlinks a service (what it brought here stays).
#[utoipa::path(operation_id = "delete_tracker", delete, path = "/me/tracking/{kind}", tag = "me",
    params(("kind" = String, Path, description = "`trakt`, `simkl` or `letterboxd`")),
    responses((status = 204), (status = 404, body = crate::error::Problem)))]
pub async fn delete(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(kind): ApiPath<String>,
) -> Result<StatusCode, ApiError> {
    own_account(&current)?;
    let removed = sqlx::query("DELETE FROM user_trackers WHERE user_id = ? AND kind = ?")
        .bind(current.user.id)
        .bind(service(&kind)?.key())
        .execute(&state.db)
        .await?
        .rows_affected();
    if removed == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

/// Syncs a linked service now; the link then shows what it did, or why it failed.
#[utoipa::path(operation_id = "sync_tracker", post, path = "/me/tracking/{kind}/sync", tag = "me",
    params(("kind" = String, Path, description = "`trakt`, `simkl` or `letterboxd`")),
    responses((status = 200, body = Trackers), (status = 404, body = crate::error::Problem)))]
pub async fn sync(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(kind): ApiPath<String>,
) -> Result<Json<Trackers>, ApiError> {
    own_account(&current)?;
    let service = service(&kind)?;
    let linked: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM user_trackers WHERE user_id = ? AND kind = ?)",
    )
    .bind(current.user.id)
    .bind(service.key())
    .fetch_one(&state.db)
    .await?;
    if !linked {
        return Err(ApiError::NotFound);
    }
    // Its error is kept on the link.
    let _ = tracking::sync(&state, current.user.id, service).await;
    Ok(Json(read(&state, &current).await?))
}

/// Imports a Letterboxd export (the zip from letterboxd.com/settings/data, or one of its CSV
/// files): watched films, ratings, and the watchlist into Later, for films in the libraries.
#[utoipa::path(operation_id = "import_letterboxd", post, path = "/me/tracking/letterboxd/import", tag = "me",
    params(ImportQuery),
    request_body(content = Vec<u8>, content_type = "application/octet-stream", description = "The zip, or a CSV file"),
    responses((status = 200, body = LetterboxdImport), (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem), (status = 413, body = crate::error::Problem)))]
pub async fn import_letterboxd(
    State(state): State<AppState>,
    current: CurrentUser,
    Query(query): Query<ImportQuery>,
    body: Result<Bytes, BytesRejection>,
) -> Result<Json<LetterboxdImport>, ApiError> {
    own_account(&current)?;
    let body = body.map_err(|e| ApiError::Rejected(e.status(), e.body_text()))?;
    let (remote, rows) = letterboxd::read_export(&body, query.watchlist)
        .map_err(|e| ApiError::BadRequest(format!("{e:#}")))?;
    let index = tracking::Index::load(&state).await?;
    let mut films = std::collections::HashSet::new();
    let refs = remote.watched.iter().map(|(r, _)| r);
    let refs = refs
        .chain(remote.ratings.iter().map(|(r, ..)| r))
        .chain(remote.watchlist.iter().map(|(r, _)| r));
    let missing = refs
        .filter(|r| films.insert(*r) && index.find(r).is_none())
        .count();
    let added = tracking::apply(&state, current.user.id, &index, &remote, None).await?;
    Ok(Json(LetterboxdImport {
        rows: rows as i64,
        added,
        missing: missing as i64,
    }))
}

/// The person's watched films as a CSV file Letterboxd imports (letterboxd.com/import).
#[utoipa::path(operation_id = "export_letterboxd", get, path = "/me/tracking/letterboxd/export", tag = "me",
    responses((status = 200, description = "CSV: Title, Year, tmdbID, imdbID, WatchedDate, Rating10", content_type = "text/csv")))]
pub async fn export_letterboxd(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Response, ApiError> {
    let csv = letterboxd::export(&state, current.user.id).await?;
    Ok((
        [
            (header::CONTENT_TYPE, "text/csv; charset=utf-8"),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"lithium-letterboxd.csv\"",
            ),
        ],
        csv,
    )
        .into_response())
}
