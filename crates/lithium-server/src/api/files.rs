//! Media files: direct streaming, media information and seek preview frames.

use std::path::PathBuf;

use axum::Json;
use axum::extract::{Request, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use tower::ServiceExt;
use tower_http::services::ServeFile;

use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiPath, ApiQuery};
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
        crate::parental::limits_filter("i", &user.user)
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

/// A file for the server's own work, whoever may see it.
pub(crate) async fn load(state: &AppState, id: i64) -> Result<File, ApiError> {
    let (path, library_id, probe): (String, i64, Option<String>) =
        sqlx::query_as("SELECT path, library_id, probe FROM media_files WHERE id = ?")
            .bind(id)
            .fetch_optional(&state.db)
            .await?
            .ok_or(ApiError::NotFound)?;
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
    crate::parental::may_play_now(&current.user)?;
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

#[derive(Debug, serde::Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in = Query)]
pub struct FrameQuery {
    /// Seconds into the file. Clients snap it to a few seconds so the browser's cache serves repeats.
    pub t: u32,
}

/// Frames made at once, server-wide: scrubbing never takes the CPU from playback.
static FRAMES: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);

/// Width of a seek preview frame, in pixels.
const FRAME_WIDTH: u32 = 320;

/// The seek preview frame at `t`: the keyframe at or before it, made on demand and never stored on
/// the server (no pass over the file, no disk). Only that keyframe is decoded, so it takes a fraction
/// of a second; FFmpeg stops when the client gives up on the request.
#[utoipa::path(
    get,
    path = "/files/{id}/frame",
    tag = "playback",
    params(("id" = i64, Path, description = "Media file id"), FrameQuery),
    responses(
        (status = 200, description = "The frame, 320 px wide", content_type = "image/jpeg"),
        (status = 404, description = "Not visible, missing, or no picture at that time", body = crate::error::Problem),
        (status = 503, description = "FFmpeg is not available", body = crate::error::Problem),
    )
)]
pub async fn frame(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiQuery(query): ApiQuery<FrameQuery>,
) -> Result<Response, ApiError> {
    let file = visible_file(&state, &current, id).await?;
    let path = file.path.to_string_lossy();
    if !state.shares.exists(&path).await {
        return Err(ApiError::NotFound);
    }
    let _slot = FRAMES.acquire().await.map_err(anyhow::Error::from)?;
    let run = tokio::process::Command::new(&state.transcoder.ffmpeg)
        // Only keyframes are decoded, and the seek stops at the one before `t` instead of decoding on to it.
        .args([
            "-hide_banner",
            "-v",
            "error",
            "-nostdin",
            "-skip_frame",
            "nokey",
            "-noaccurate_seek",
            "-ss",
        ])
        .arg(query.t.to_string())
        .arg("-i")
        .arg(state.shares.input(&path))
        // `V`: the picture, not an attached cover.
        .args(["-map", "0:V:0", "-frames:v", "1", "-vf"])
        .arg(format!("scale={FRAME_WIDTH}:-2"))
        .args(["-q:v", "5", "-f", "image2", "-c:v", "mjpeg", "pipe:1"])
        .kill_on_drop(true)
        .output();
    let output = match tokio::time::timeout(std::time::Duration::from_secs(15), run).await {
        Err(_) => return Err(ApiError::NotFound),
        Ok(Err(e)) if e.kind() == std::io::ErrorKind::NotFound => {
            return Err(ApiError::Rejected(
                StatusCode::SERVICE_UNAVAILABLE,
                "FFmpeg is not available on the server".into(),
            ));
        }
        Ok(result) => result.map_err(anyhow::Error::from)?,
    };
    if !output.status.success() || output.stdout.is_empty() {
        tracing::debug!(id, t = query.t, stderr = %String::from_utf8_lossy(&output.stderr).trim(), "no frame");
        return Err(ApiError::NotFound);
    }
    Ok((
        [
            (header::CONTENT_TYPE, "image/jpeg"),
            // The client's cache is the only one: the server keeps nothing.
            (header::CACHE_CONTROL, "private, max-age=86400"),
        ],
        output.stdout,
    )
        .into_response())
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
