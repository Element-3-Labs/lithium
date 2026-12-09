//! Media files: direct streaming, media information and preview thumbnails.

use std::path::PathBuf;

use axum::Json;
use axum::extract::{Request, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use tower::ServiceExt;
use tower_http::services::ServeFile;

use serde::Serialize;
use utoipa::ToSchema;

use crate::AppState;
use crate::analysis;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiPath};
use crate::library;
use crate::media::{self, MediaInfo, ProbeError};

pub(crate) struct File {
    pub path: PathBuf,
    pub library_id: i64,
    probe: Option<String>,
}

impl File {
    /// Its media info is cached: the file was there and read.
    pub(crate) fn known(&self) -> bool {
        self.probe.is_some()
    }
}

/// A file the user may see; `404` otherwise.
pub(crate) async fn visible_file(
    state: &AppState,
    user: &CurrentUser,
    id: i64,
) -> Result<File, ApiError> {
    let row: Option<(String, i64, Option<String>)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT f.path, f.library_id, f.probe FROM media_files f JOIN items i ON i.id = f.item_id
         WHERE f.id = ? AND {}",
        library::age_filter("i", user.user.max_age)
    )))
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
    state
        .analysis
        .playing(current.user.id, id, current.session_id, None);
    let path = file.path.to_string_lossy();
    if !state.shares.exists(&path).await {
        state.scanner.request(file.library_id);
        return Err(ApiError::NotFound);
    }
    if crate::share::is_share(&path) {
        return Ok(crate::share::loopback::respond(&state.shares, &path, request.headers()).await);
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
    let info = media::probe(
        &state.ffprobe,
        std::path::Path::new(&state.shares.input(&file.path.to_string_lossy())),
    )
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

/// Layout of a file's seek preview thumbnails: tile `i` shows time `i * interval` and sits at
/// column `i % columns`, row `(i / columns) % rows` of sheet `i / (columns * rows)`.
#[derive(Debug, Serialize, ToSchema)]
pub struct Thumbnails {
    /// Seconds between tiles.
    pub interval: i64,
    /// Tile size in pixels.
    pub width: i64,
    pub height: i64,
    pub columns: i64,
    pub rows: i64,
    /// Tiles in all sheets; clamp the tile index to `count - 1`.
    pub count: i64,
    /// Sheet image URLs, in order.
    pub sheets: Vec<String>,
}

/// Preview thumbnail layout. `404` until they are made; asking moves the file to the front.
#[utoipa::path(
    get,
    path = "/files/{id}/thumbnails",
    tag = "playback",
    params(("id" = i64, Path, description = "Media file id")),
    responses(
        (status = 200, body = Thumbnails),
        (status = 404, description = "Not made yet, or not visible", body = crate::error::Problem),
    )
)]
pub async fn thumbnails(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Thumbnails>, ApiError> {
    visible_file(&state, &current, id).await?;
    let row: Option<(i64, i64, i64, i64, i64, i64, i64)> = sqlx::query_as(
        "SELECT interval, width, height, columns, rows, count, sheets FROM thumbnails
         WHERE file_id = ? AND state = 'ready'",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await?;
    let Some((interval, width, height, columns, rows, count, sheets)) = row else {
        state.analysis.prioritize(id);
        return Err(ApiError::NotFound);
    };
    Ok(Json(Thumbnails {
        interval,
        width,
        height,
        columns,
        rows,
        count,
        sheets: (0..sheets)
            .map(|n| format!("/api/v1/files/{id}/thumbnails/{n}"))
            .collect(),
    }))
}

/// One sheet of preview thumbnails.
#[utoipa::path(
    get,
    path = "/files/{id}/thumbnails/{n}",
    tag = "playback",
    params(
        ("id" = i64, Path, description = "Media file id"),
        ("n" = u32, Path, description = "Sheet number, from 0"),
    ),
    responses(
        (status = 200, description = "Sheet", content_type = "image/jpeg"),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn thumbnail_sheet(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath((id, n)): ApiPath<(i64, u32)>,
) -> Result<Response, ApiError> {
    visible_file(&state, &current, id).await?;
    let dir = state.data_dir.join("thumbnails").join(id.to_string());
    let bytes = tokio::fs::read(analysis::sheet_path(&dir, n))
        .await
        .map_err(|_| ApiError::NotFound)?;
    Ok((
        [
            (header::CONTENT_TYPE, "image/jpeg"),
            (header::CACHE_CONTROL, "private, max-age=604800"),
        ],
        bytes,
    )
        .into_response())
}

#[derive(Debug, serde::Deserialize, utoipa::ToSchema)]
pub struct Warm {
    /// The songs coming next, in order (at most 20).
    pub item_ids: Vec<i64>,
}

/// The songs coming next (a queue, an album): their first megabyte is read from their share now,
/// in the background, so each starts without waiting on the NAS. Files that aren't on a share
/// need nothing.
#[utoipa::path(post, path = "/items/warm", operation_id = "warm_items", tag = "playback",
    request_body = Warm,
    responses((status = 202), (status = 400, body = crate::error::Problem)))]
pub async fn warm(
    axum::extract::State(state): axum::extract::State<AppState>,
    current: CurrentUser,
    crate::error::ApiJson(body): crate::error::ApiJson<Warm>,
) -> Result<axum::http::StatusCode, ApiError> {
    if body.item_ids.len() > 20 {
        return Err(ApiError::BadRequest("at most 20 items at once".into()));
    }
    let mut paths = Vec::new();
    let mut seen = Vec::new();
    for id in body.item_ids {
        // Only what the person may see; the first file, as playback takes.
        let path: Option<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT f.path FROM media_files f JOIN items i ON i.id = f.item_id WHERE i.id = ?2 AND {}
             ORDER BY f.path LIMIT 1",
            library::item_visible("i", &current)
        )))
        .bind(current.user.id)
        .bind(id)
        .fetch_optional(&state.db)
        .await?;
        if path.is_some() {
            seen.push(id);
        }
        paths.extend(path.filter(|p| crate::share::is_share(p)));
    }
    // Their genres too, ahead of the rest (the equalizer's style presets), when still unread.
    crate::library::genres::read_now(&state, seen);
    if !paths.is_empty() {
        let shares = std::sync::Arc::clone(&state.shares);
        tokio::spawn(async move {
            for path in paths {
                if let Err(e) = shares.warm(&path).await {
                    tracing::debug!(path, error = %e, "start of a share file not read ahead");
                }
            }
        });
    }
    Ok(axum::http::StatusCode::ACCEPTED)
}
