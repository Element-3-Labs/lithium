//! Media files: direct streaming and media information.

use std::path::PathBuf;

use axum::Json;
use axum::extract::{Request, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use tower::ServiceExt;
use tower_http::services::ServeFile;

use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiPath};
use crate::library;
use crate::media::{self, MediaInfo, ProbeError};

pub(crate) struct File {
    pub path: PathBuf,
    pub library_id: i64,
    probe: Option<String>,
}

/// A file the user may see; `404` otherwise.
pub(crate) async fn visible_file(
    state: &AppState,
    user: &CurrentUser,
    id: i64,
) -> Result<File, ApiError> {
    let row: Option<(String, i64, Option<String>)> = sqlx::query_as(&format!(
        "SELECT f.path, f.library_id, f.probe FROM media_files f JOIN items i ON i.id = f.item_id
         WHERE f.id = ? AND {}",
        library::age_filter("i", user.user.max_age)
    ))
    .bind(id)
    .fetch_optional(&state.db)
    .await?;
    let (path, library_id, probe) = row.ok_or(ApiError::NotFound)?;
    library::visible_library(state, user, library_id).await?;
    Ok(File {
        path: path.into(),
        library_id,
        probe,
    })
}

/// The file's bytes, with HTTP range requests for seeking.
#[utoipa::path(
    get,
    path = "/files/{id}/stream",
    tag = "playback",
    params(("id" = i64, Path, description = "Media file id")),
    responses(
        (status = 200, description = "Whole file"),
        (status = 206, description = "Requested byte range"),
        (status = 404, body = crate::error::Problem),
        (status = 416, description = "Range not satisfiable"),
    )
)]
pub async fn stream(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    request: Request,
) -> Result<Response, ApiError> {
    let file = visible_file(&state, &current, id).await?;
    if !tokio::fs::try_exists(&file.path).await.unwrap_or(false) {
        state.scanner.request(file.library_id);
        return Err(ApiError::NotFound);
    }
    match ServeFile::new(&file.path).oneshot(request).await {
        Ok(response) => Ok(response.into_response()),
        Err(never) => match never {},
    }
}

/// Container, duration and streams of a file (read once with ffprobe, then cached).
#[utoipa::path(
    get,
    path = "/files/{id}/info",
    tag = "playback",
    params(("id" = i64, Path, description = "Media file id")),
    responses(
        (status = 200, body = MediaInfo),
        (status = 404, body = crate::error::Problem),
        (status = 422, description = "Not a readable media file", body = crate::error::Problem),
        (status = 503, description = "ffprobe is not available", body = crate::error::Problem),
    )
)]
pub async fn info(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<MediaInfo>, ApiError> {
    let file = visible_file(&state, &current, id).await?;
    let info = media_info(&state, id, &file).await?;
    Ok(Json(info))
}

/// Media info of a file: cached after the first probe (a changed file gets a new row).
pub(crate) async fn media_info(
    state: &AppState,
    id: i64,
    file: &File,
) -> Result<MediaInfo, ApiError> {
    if let Some(cached) = file
        .probe
        .as_deref()
        .and_then(|p| serde_json::from_str(p).ok())
    {
        return Ok(cached);
    }
    let info = media::probe(&state.ffprobe, &file.path)
        .await
        .map_err(|e| match e {
            ProbeError::NotInstalled(_) => {
                tracing::warn!(error = %e, "media info unavailable");
                ApiError::Rejected(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "ffprobe is not available on the server".into(),
                )
            }
            ProbeError::NotMedia(reason) => ApiError::Rejected(
                StatusCode::UNPROCESSABLE_ENTITY,
                format!("not a readable media file: {reason}"),
            ),
            ProbeError::Other(e) => ApiError::Internal(e),
        })?;
    sqlx::query("UPDATE media_files SET probe = ? WHERE id = ?")
        .bind(serde_json::to_string(&info).map_err(anyhow::Error::from)?)
        .bind(id)
        .execute(&state.db)
        .await?;
    Ok(info)
}
