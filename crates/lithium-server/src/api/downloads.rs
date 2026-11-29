//! Downloads through the embedded torrent engine, and their settings (admins).

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::acquire::torrents::{
    self, AddError, Download, DownloadSettings, NewDownload, Target, resolve_link,
};
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson, ApiPath, ApiQuery};
use crate::metadata::set_setting;

#[derive(Debug, Serialize, ToSchema)]
pub struct Downloads {
    /// Why the engine isn't running, e.g. the bound network interface is missing.
    pub engine_error: Option<String>,
    pub downloads: Vec<Download>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct AddDownload {
    /// A magnet link or a `.torrent` URL (typically a search result's `download`).
    pub link: String,
    /// `torrent` (default) or `usenet`.
    pub protocol: Option<String>,
    pub release_title: Option<String>,
    pub indexer_id: Option<i64>,
    pub size: Option<i64>,
    /// The search result's guid, so it is never grabbed again for the same wanted entry.
    pub guid: Option<String>,
    /// The wanted movie or show it is for.
    pub wanted_id: Option<i64>,
    pub season: Option<i64>,
    /// Episode numbers; leave out with a season for a season pack.
    pub episodes: Option<Vec<i64>>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct RemoveQuery {
    /// Also delete the downloaded files.
    #[serde(default)]
    pub delete_files: bool,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct UpdateDownloadSettings {
    pub folder: Option<String>,
    pub port: Option<u16>,
    /// An empty string removes the interface binding.
    pub interface: Option<String>,
    pub seed_ratio: Option<f64>,
    pub seed_minutes: Option<i64>,
    /// An empty string goes back to the default.
    pub movie_template: Option<String>,
    /// An empty string goes back to the default.
    pub episode_template: Option<String>,
}

fn adding(e: AddError) -> ApiError {
    match e {
        AddError::Duplicate => ApiError::Conflict(e.to_string()),
        AddError::Invalid(message) => ApiError::BadRequest(message),
        AddError::Other(e) => ApiError::Rejected(StatusCode::SERVICE_UNAVAILABLE, format!("{e:#}")),
    }
}

/// All downloads, with live progress.
#[utoipa::path(operation_id = "list_downloads", get, path = "/downloads", tag = "acquisition",
    responses((status = 200, body = Downloads), (status = 403, body = crate::error::Problem)))]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Downloads>, ApiError> {
    current.require_admin()?;
    let downloads = state.torrents.list().await?;
    let engine_error = state
        .torrents
        .error
        .lock()
        .expect("engine error lock")
        .clone();
    Ok(Json(Downloads {
        engine_error,
        downloads,
    }))
}

/// Starts a download from a magnet link or a `.torrent` URL.
#[utoipa::path(operation_id = "add_download", post, path = "/downloads", tag = "acquisition", request_body = AddDownload,
    responses(
        (status = 201, body = Download),
        (status = 400, description = "Not a torrent, or a Usenet release", body = crate::error::Problem),
        (status = 409, description = "Already downloading", body = crate::error::Problem),
        (status = 503, description = "The engine can't run", body = crate::error::Problem),
    ))]
pub async fn add(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<AddDownload>,
) -> Result<(StatusCode, Json<Download>), ApiError> {
    current.require_admin()?;
    if body.protocol.as_deref() == Some("usenet") {
        return Err(ApiError::BadRequest(
            "Usenet releases need an external Usenet client, which isn't supported yet".into(),
        ));
    }
    if let Some(id) = body.wanted_id
        && sqlx::query_scalar::<_, i64>("SELECT id FROM wanted WHERE id = ?")
            .bind(id)
            .fetch_optional(&state.db)
            .await?
            .is_none()
    {
        return Err(ApiError::BadRequest(
            "wanted_id is not on the wanted list".into(),
        ));
    }
    let (source, torrent) = resolve_link(&body.link).await.map_err(adding)?;
    let target = body.wanted_id.map(|wanted_id| Target {
        wanted_id,
        season: body.season,
        episodes: body.episodes.clone().unwrap_or_default(),
    });
    let new = NewDownload {
        source,
        torrent,
        release_title: body.release_title,
        indexer_id: body.indexer_id,
        size: body.size,
        guid: body.guid,
        target,
    };
    let download = state.torrents.add(new).await.map_err(adding)?;
    Ok((StatusCode::CREATED, Json(download)))
}

/// Imports a finished download into its wanted entry's library again (after a failed import).
#[utoipa::path(operation_id = "import_download", post, path = "/downloads/{id}/import", tag = "acquisition",
    params(("id" = i64, Path, description = "Download id")),
    responses(
        (status = 202, description = "Import queued"),
        (status = 400, description = "Not finished, or not for a wanted movie or show", body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    ))]
pub async fn import(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    current.require_admin()?;
    let (wanted, completed): (Option<i64>, Option<String>) =
        sqlx::query_as("SELECT wanted_id, completed_at FROM downloads WHERE id = ?")
            .bind(id)
            .fetch_optional(&state.db)
            .await?
            .ok_or(ApiError::NotFound)?;
    if wanted.is_none() {
        return Err(ApiError::BadRequest(
            "only downloads for a wanted movie or show are imported".into(),
        ));
    }
    if completed.is_none() {
        return Err(ApiError::BadRequest("the download hasn't finished".into()));
    }
    sqlx::query("UPDATE downloads SET import_error = NULL WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    state
        .monitor
        .request(&state, crate::acquire::monitor::Job::Import(id));
    Ok(StatusCode::ACCEPTED)
}

/// Pauses a download.
#[utoipa::path(operation_id = "pause_download", post, path = "/downloads/{id}/pause", tag = "acquisition",
    params(("id" = i64, Path, description = "Download id")),
    responses((status = 204, description = "Paused"), (status = 404, body = crate::error::Problem)))]
pub async fn pause(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    current.require_admin()?;
    if state.torrents.pause(id).await? {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError::NotFound)
    }
}

/// Resumes a download (or its seeding).
#[utoipa::path(operation_id = "resume_download", post, path = "/downloads/{id}/resume", tag = "acquisition",
    params(("id" = i64, Path, description = "Download id")),
    responses((status = 204, description = "Resumed"), (status = 404, body = crate::error::Problem)))]
pub async fn resume(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    current.require_admin()?;
    if state.torrents.resume_download(id).await? {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError::NotFound)
    }
}

/// Removes a download; its files stay unless `delete_files` is set.
#[utoipa::path(operation_id = "remove_download", delete, path = "/downloads/{id}", tag = "acquisition",
    params(("id" = i64, Path, description = "Download id"), RemoveQuery),
    responses((status = 204, description = "Removed"), (status = 404, body = crate::error::Problem)))]
pub async fn remove(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiQuery(query): ApiQuery<RemoveQuery>,
) -> Result<StatusCode, ApiError> {
    current.require_admin()?;
    if state.torrents.remove(id, query.delete_files).await? {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError::NotFound)
    }
}

/// Download settings.
#[utoipa::path(operation_id = "get_download_settings", get, path = "/settings/downloads", tag = "settings",
    responses((status = 200, body = DownloadSettings), (status = 403, body = crate::error::Problem)))]
pub async fn get_settings(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<DownloadSettings>, ApiError> {
    current.require_admin()?;
    Ok(Json(torrents::settings(&state.db, &state.data_dir).await?))
}

/// Changes download settings; the engine restarts with them.
#[utoipa::path(operation_id = "update_download_settings", put, path = "/settings/downloads", tag = "settings", request_body = UpdateDownloadSettings,
    responses((status = 200, body = DownloadSettings), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn update_settings(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<UpdateDownloadSettings>,
) -> Result<Json<DownloadSettings>, ApiError> {
    current.require_admin()?;
    for template in [&body.movie_template, &body.episode_template]
        .into_iter()
        .flatten()
    {
        if template.len() > 200 || template.contains(['/', '\\']) {
            return Err(ApiError::BadRequest(
                "a template is a file name: up to 200 characters, without / or \\".into(),
            ));
        }
    }
    for (key, template) in [
        (torrents::SETTING_MOVIE_TEMPLATE, &body.movie_template),
        (torrents::SETTING_EPISODE_TEMPLATE, &body.episode_template),
    ] {
        if let Some(template) = template {
            let template = template.trim();
            set_setting(&state.db, key, (!template.is_empty()).then_some(template)).await?;
        }
    }
    let engine_changed = body.folder.is_some()
        || body.port.is_some()
        || body.interface.is_some()
        || body.seed_ratio.is_some()
        || body.seed_minutes.is_some();
    if let Some(folder) = &body.folder {
        let path = std::path::Path::new(folder.trim());
        if !path.is_absolute() {
            return Err(ApiError::BadRequest(
                "the downloads folder must be an absolute path".into(),
            ));
        }
        tokio::fs::create_dir_all(path)
            .await
            .map_err(|e| ApiError::BadRequest(format!("cannot use {folder}: {e}")))?;
        set_setting(
            &state.db,
            torrents::SETTING_DIR,
            Some(&path.to_string_lossy()),
        )
        .await?;
    }
    if let Some(port) = body.port {
        if port < 1024 {
            return Err(ApiError::BadRequest("use a port from 1024 to 65535".into()));
        }
        set_setting(&state.db, torrents::SETTING_PORT, Some(&port.to_string())).await?;
    }
    if let Some(interface) = &body.interface {
        let interface = interface.trim();
        set_setting(
            &state.db,
            torrents::SETTING_INTERFACE,
            Some(interface).filter(|i| !i.is_empty()),
        )
        .await?;
    }
    if let Some(ratio) = body.seed_ratio {
        if !(0.0..=100.0).contains(&ratio) {
            return Err(ApiError::BadRequest("seed_ratio must be 0 to 100".into()));
        }
        set_setting(
            &state.db,
            torrents::SETTING_SEED_RATIO,
            Some(&ratio.to_string()),
        )
        .await?;
    }
    if let Some(minutes) = body.seed_minutes {
        if minutes < 0 {
            return Err(ApiError::BadRequest(
                "seed_minutes can't be negative".into(),
            ));
        }
        set_setting(
            &state.db,
            torrents::SETTING_SEED_MINUTES,
            Some(&minutes.to_string()),
        )
        .await?;
    }
    if engine_changed {
        state.torrents.restart().await;
        if let Err(e) = state.torrents.resume().await {
            tracing::warn!(error = format!("{e:#}"), "downloads not resumed");
        }
    }
    Ok(Json(torrents::settings(&state.db, &state.data_dir).await?))
}
