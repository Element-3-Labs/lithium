//! Optimized versions, for admins: ask for them per title, keep a library optimized, list and
//! remove them (see `crate::optimized`).

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use super::AppState;
use super::items::visible_item;
use crate::auth::{Admin, NOW};
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::optimized::Target;

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct OptimizedVersion {
    pub id: i64,
    /// The title it's a version of (a movie or an episode).
    pub item_id: i64,
    /// e.g. `Heat`, or `The Wire · S1E2 · The Detail`.
    pub title: String,
    pub target: Target,
    /// `waiting`, `making`, `ready`, `failed`, or `not_needed` (the file already plays everywhere).
    pub status: String,
    /// How far it's made (0–1), while it's being made.
    #[sqlx(skip)]
    pub progress: Option<f64>,
    /// Bytes, once ready.
    pub size: Option<i64>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct OptimizedLibrary {
    pub id: i64,
    pub name: String,
    /// Every movie and episode of it is kept optimized for this; none when null.
    pub optimize: Option<Target>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct OptimizedVersions {
    pub versions: Vec<OptimizedVersion>,
    /// Movie and show libraries.
    pub libraries: Vec<OptimizedLibrary>,
}

#[utoipa::path(
    operation_id = "list_optimized",
    get,
    path = "/optimized",
    tag = "server",
    responses((status = 200, body = OptimizedVersions), (status = 403, body = crate::error::Problem))
)]
pub async fn list(
    State(state): State<AppState>,
    Admin(_): Admin,
) -> Result<Json<OptimizedVersions>, ApiError> {
    let mut versions: Vec<OptimizedVersion> = sqlx::query_as(
        "SELECT o.id, i.id AS item_id,
                CASE WHEN i.kind = 'episode' THEN
                     coalesce(show.title || ' · ', '') || 'S' || coalesce(season.index_number, 0)
                     || 'E' || coalesce(i.index_number, 0) || ' · ' || i.title
                ELSE i.title END AS title,
                o.target, o.status, o.size, o.error
         FROM optimized_versions o JOIN media_files f ON f.id = o.file_id
         JOIN items i ON i.id = f.item_id
         LEFT JOIN items season ON season.id = i.parent_id
         LEFT JOIN items show ON show.id = season.parent_id
         WHERE o.status != 'removed'
         ORDER BY o.status = 'making' DESC, o.status = 'waiting' DESC, o.id DESC",
    )
    .fetch_all(&state.db)
    .await?;
    for version in &mut versions {
        version.progress = state.optimized.progress(version.id);
    }
    let libraries = sqlx::query_as(
        "SELECT id, name, optimize FROM libraries WHERE kind IN ('movies', 'shows') ORDER BY name",
    )
    .fetch_all(&state.db)
    .await?;
    Ok(Json(OptimizedVersions {
        versions,
        libraries,
    }))
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct OptimizeTitle {
    /// A movie, show, season or episode: each of its video files gets a version.
    pub item_id: i64,
    pub target: Target,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct OptimizeQueued {
    /// Versions newly asked for (those already there are left as they are; removed ones come back).
    pub queued: i64,
}

#[utoipa::path(
    operation_id = "optimize_title",
    post,
    path = "/optimized",
    tag = "server",
    request_body = OptimizeTitle,
    responses(
        (status = 200, body = OptimizeQueued),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn optimize(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiJson(body): ApiJson<OptimizeTitle>,
) -> Result<Json<OptimizeQueued>, ApiError> {
    visible_item(&state, &current, body.item_id).await?;
    let queued = sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO optimized_versions (file_id, target, created_at)
         SELECT f.id, ?1, {NOW} FROM media_files f JOIN items i ON i.id = f.item_id
         WHERE i.kind IN ('movie', 'episode')
           AND (i.id = ?2 OR i.parent_id = ?2
                OR i.parent_id IN (SELECT id FROM items WHERE parent_id = ?2))
         ON CONFLICT (file_id, target) DO UPDATE SET status = 'waiting', created_at = excluded.created_at
         WHERE status = 'removed'"
    )))
    .bind(body.target)
    .bind(body.item_id)
    .execute(&state.db)
    .await?
    .rows_affected() as i64;
    state.optimized.wake.notify_one();
    Ok(Json(OptimizeQueued { queued }))
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct LibraryOptimize {
    /// Null stops keeping new files optimized (versions made stay).
    pub optimize: Option<Target>,
}

#[utoipa::path(
    operation_id = "set_library_optimize",
    put,
    path = "/optimized/libraries/{id}",
    tag = "server",
    params(("id" = i64, Path, description = "Library id")),
    request_body = LibraryOptimize,
    responses(
        (status = 204),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn set_library(
    State(state): State<AppState>,
    Admin(_): Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<LibraryOptimize>,
) -> Result<StatusCode, ApiError> {
    let changed = sqlx::query(
        "UPDATE libraries SET optimize = ? WHERE id = ? AND kind IN ('movies', 'shows')",
    )
    .bind(body.optimize)
    .bind(id)
    .execute(&state.db)
    .await?
    .rows_affected();
    if changed == 0 {
        return Err(ApiError::NotFound);
    }
    state.optimized.wake.notify_one();
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    operation_id = "delete_optimized",
    delete,
    path = "/optimized/{id}",
    tag = "server",
    params(("id" = i64, Path, description = "Version id")),
    responses(
        (status = 204),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
        (status = 409, body = crate::error::Problem),
    )
)]
pub async fn delete(
    State(state): State<AppState>,
    Admin(_): Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    let status: Option<String> = sqlx::query_scalar(
        "SELECT status FROM optimized_versions WHERE id = ? AND status != 'removed'",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await?;
    match status.as_deref() {
        None => return Err(ApiError::NotFound),
        Some("making") => {
            return Err(ApiError::Conflict(
                "It’s being made: pause the job, or wait until it’s done.".into(),
            ));
        }
        _ => {}
    }
    sqlx::query(
        "UPDATE optimized_versions SET status = 'removed', size = NULL, info = NULL, audio = NULL
         WHERE id = ?",
    )
    .bind(id)
    .execute(&state.db)
    .await?;
    let _ = tokio::fs::remove_file(crate::optimized::path(&state, id)).await;
    Ok(StatusCode::NO_CONTENT)
}
