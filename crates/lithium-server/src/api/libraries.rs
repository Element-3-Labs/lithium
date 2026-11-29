//! Library management, access grants and scans.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::{CurrentUser, NOW};
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::library::{self, Library, LibraryKind};

#[derive(Debug, Deserialize, ToSchema)]
pub struct CreateLibrary {
    pub name: String,
    pub kind: LibraryKind,
    /// Absolute paths of existing folders on the server.
    pub folders: Vec<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct UpdateLibrary {
    pub name: Option<String>,
    /// Replaces the folder list.
    pub folders: Option<Vec<String>>,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct LibraryAccess {
    /// Users (role `user`) who may see the library. Owner and admins always can.
    pub user_ids: Vec<i64>,
}

async fn after_folder_change(state: &AppState, library_id: Option<i64>) {
    if let Err(e) = state.scanner.refresh_watchers().await {
        tracing::warn!(error = format!("{e:#}"), "cannot refresh folder watchers");
    }
    if let Some(id) = library_id {
        state.scanner.request(id);
    }
}

/// Libraries the signed-in user can see.
#[utoipa::path(get, path = "/libraries", tag = "libraries", responses((status = 200, body = Vec<Library>)))]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<Library>>, ApiError> {
    Ok(Json(library::visible_libraries(&state, &current).await?))
}

/// Creates a library and starts scanning it.
#[utoipa::path(
    operation_id = "create_library",
    post,
    path = "/libraries",
    tag = "libraries",
    request_body = CreateLibrary,
    responses(
        (status = 201, body = Library),
        (status = 400, description = "Invalid name or folder", body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
    )
)]
pub async fn create(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<CreateLibrary>,
) -> Result<(StatusCode, Json<Library>), ApiError> {
    current.require_admin()?;
    let name = library::validate_name(&body.name)?;
    let folders = library::validate_folders(&body.folders)?;

    let mut tx = crate::db::begin_write(&state.db).await?;
    let id: i64 = sqlx::query_scalar(&format!(
        "INSERT INTO libraries (name, kind, created_at) VALUES (?, ?, {NOW}) RETURNING id"
    ))
    .bind(&name)
    .bind(body.kind)
    .fetch_one(&mut *tx)
    .await?;
    for folder in &folders {
        sqlx::query("INSERT INTO library_folders (library_id, path) VALUES (?, ?)")
            .bind(id)
            .bind(folder)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;

    after_folder_change(&state, Some(id)).await;
    Ok((
        StatusCode::CREATED,
        Json(library::visible_library(&state, &current, id).await?),
    ))
}

/// One library.
#[utoipa::path(
    operation_id = "get_library",
    get,
    path = "/libraries/{id}",
    tag = "libraries",
    params(("id" = i64, Path, description = "Library id")),
    responses((status = 200, body = Library), (status = 404, body = crate::error::Problem))
)]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Library>, ApiError> {
    Ok(Json(library::visible_library(&state, &current, id).await?))
}

/// Renames a library or replaces its folders (which triggers a scan).
#[utoipa::path(
    operation_id = "update_library",
    patch,
    path = "/libraries/{id}",
    tag = "libraries",
    params(("id" = i64, Path, description = "Library id")),
    request_body = UpdateLibrary,
    responses(
        (status = 200, body = Library),
        (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn update(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<UpdateLibrary>,
) -> Result<Json<Library>, ApiError> {
    current.require_admin()?;
    let existing = library::visible_library(&state, &current, id).await?;
    let name = body
        .name
        .as_deref()
        .map(library::validate_name)
        .transpose()?;
    let folders = body
        .folders
        .as_deref()
        .map(library::validate_folders)
        .transpose()?;

    let mut tx = crate::db::begin_write(&state.db).await?;
    if let Some(name) = name {
        sqlx::query("UPDATE libraries SET name = ? WHERE id = ?")
            .bind(name)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    let folders_changed = folders.as_ref().is_some_and(|f| *f != existing.folders);
    if let Some(folders) = folders.filter(|_| folders_changed) {
        for old in existing.folders.iter().filter(|old| !folders.contains(old)) {
            sqlx::query("DELETE FROM library_folders WHERE library_id = ? AND path = ?")
                .bind(id)
                .bind(old)
                .execute(&mut *tx)
                .await?;
        }
        for new in folders.iter().filter(|new| !existing.folders.contains(new)) {
            sqlx::query("INSERT INTO library_folders (library_id, path) VALUES (?, ?)")
                .bind(id)
                .bind(new)
                .execute(&mut *tx)
                .await?;
        }
    }
    tx.commit().await?;

    if folders_changed {
        after_folder_change(&state, Some(id)).await;
    }
    Ok(Json(library::visible_library(&state, &current, id).await?))
}

/// Deletes a library and its index. Files on disk are not touched.
#[utoipa::path(
    operation_id = "delete_library",
    delete,
    path = "/libraries/{id}",
    tag = "libraries",
    params(("id" = i64, Path, description = "Library id")),
    responses(
        (status = 204, description = "Library deleted"),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn delete(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    current.require_admin()?;
    let result = sqlx::query("DELETE FROM libraries WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    if result.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    after_folder_change(&state, None).await;
    Ok(StatusCode::NO_CONTENT)
}

/// Starts a scan of the library.
#[utoipa::path(
    operation_id = "scan_library",
    post,
    path = "/libraries/{id}/scan",
    tag = "libraries",
    params(("id" = i64, Path, description = "Library id")),
    responses(
        (status = 202, description = "Scan started"),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn scan(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    current.require_admin()?;
    library::visible_library(&state, &current, id).await?;
    state.scanner.request(id);
    Ok(StatusCode::ACCEPTED)
}

/// Users granted access to the library.
#[utoipa::path(
    operation_id = "get_library_access",
    get,
    path = "/libraries/{id}/access",
    tag = "libraries",
    params(("id" = i64, Path, description = "Library id")),
    responses((status = 200, body = LibraryAccess), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem))
)]
pub async fn get_access(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<LibraryAccess>, ApiError> {
    current.require_admin()?;
    library::visible_library(&state, &current, id).await?;
    let user_ids = sqlx::query_scalar(
        "SELECT user_id FROM library_access WHERE library_id = ? ORDER BY user_id",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(LibraryAccess { user_ids }))
}

/// Replaces the users granted access to the library.
#[utoipa::path(
    operation_id = "set_library_access",
    put,
    path = "/libraries/{id}/access",
    tag = "libraries",
    params(("id" = i64, Path, description = "Library id")),
    request_body = LibraryAccess,
    responses(
        (status = 200, body = LibraryAccess),
        (status = 400, description = "Unknown user id", body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn set_access(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(mut body): ApiJson<LibraryAccess>,
) -> Result<Json<LibraryAccess>, ApiError> {
    current.require_admin()?;
    library::visible_library(&state, &current, id).await?;
    body.user_ids.sort_unstable();
    body.user_ids.dedup();

    let mut tx = crate::db::begin_write(&state.db).await?;
    sqlx::query("DELETE FROM library_access WHERE library_id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    for user_id in &body.user_ids {
        let exists: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM users WHERE id = ?)")
            .bind(user_id)
            .fetch_one(&mut *tx)
            .await?;
        if !exists {
            return Err(ApiError::BadRequest(format!("unknown user id {user_id}")));
        }
        sqlx::query("INSERT INTO library_access (library_id, user_id) VALUES (?, ?)")
            .bind(id)
            .bind(user_id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(Json(body))
}

/// Refreshes the metadata of a whole library, keeping matches.
#[utoipa::path(
    operation_id = "refresh_library_metadata",
    post,
    path = "/libraries/{id}/metadata/refresh",
    tag = "libraries",
    params(("id" = i64, Path, description = "Library id"), crate::api::items::RefreshQuery),
    responses(
        (status = 202, description = "Refresh queued", body = crate::api::items::Queued),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn refresh_metadata(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    crate::error::ApiQuery(query): crate::error::ApiQuery<crate::api::items::RefreshQuery>,
) -> Result<(StatusCode, Json<crate::api::items::Queued>), ApiError> {
    current.require_admin()?;
    library::visible_library(&state, &current, id).await?;
    crate::api::items::queue(&state, crate::metadata::RefreshScope::Library(id), query).await
}

/// Refreshes the metadata of every library, keeping matches.
#[utoipa::path(
    operation_id = "refresh_all_metadata",
    post,
    path = "/metadata/refresh",
    tag = "libraries",
    params(crate::api::items::RefreshQuery),
    responses(
        (status = 202, description = "Refresh queued", body = crate::api::items::Queued),
        (status = 403, body = crate::error::Problem),
    )
)]
pub async fn refresh_all_metadata(
    State(state): State<AppState>,
    current: CurrentUser,
    crate::error::ApiQuery(query): crate::error::ApiQuery<crate::api::items::RefreshQuery>,
) -> Result<(StatusCode, Json<crate::api::items::Queued>), ApiError> {
    current.require_admin()?;
    crate::api::items::queue(&state, crate::metadata::RefreshScope::All, query).await
}
