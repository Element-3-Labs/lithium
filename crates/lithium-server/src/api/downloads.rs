//! Downloads through the embedded torrent engine, and their settings (admins).

use axum::Json;
use axum::body::Bytes;
use axum::extract::State;
use axum::extract::rejection::BytesRejection;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::acquire::naming::{self, Naming};
use crate::acquire::torrents::{self, AddError, Download, DownloadSettings, NewDownload, Target};
use crate::auth::Admin;
use crate::error::{ApiError, ApiJson, ApiPath, ApiQuery};
use crate::metadata::set_setting;

#[derive(Debug, Serialize, ToSchema)]
pub struct Downloads {
    /// Why the engine isn't running, e.g. the bound network interface is missing.
    pub engine_error: Option<String>,
    pub downloads: Vec<Download>,
    /// Free bytes on the downloads folder's volume, when known.
    pub free_space: Option<u64>,
    /// The torrent port, and whether peers can reach it through the router.
    pub port: crate::acquire::ports::PortStatus,
    /// Whether the speed limits apply ("Limit speed").
    pub speed_limited: bool,
    /// Downloads wait: the downloads folder is under its minimum free space.
    pub low_disk: bool,
    /// Where the speed schedule is now, when it's on.
    pub schedule: Option<ScheduleNow>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ScheduleNow {
    /// "full", "limited" or "off" (no transfer).
    pub mode: String,
    /// When that changes: "23:00" today, "Tue 08:00" later; none when the whole week is the same.
    pub until: Option<String>,
}

/// Where the schedule is at this hour of the week.
fn schedule_now(schedule: &str, hour: usize) -> ScheduleNow {
    const DAYS: [&str; 7] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    let mode = match torrents::schedule_mode(schedule, hour) {
        b'L' => "limited",
        b'O' => "off",
        _ => "full",
    };
    let until = torrents::schedule_change(schedule, hour).map(|next| {
        let time = format!("{:02}:00", next % 24);
        // Later today (not wrapping past midnight) reads as a time alone.
        if next / 24 == hour / 24 && next > hour {
            time
        } else {
            format!("{} {time}", DAYS[next / 24])
        }
    });
    ScheduleNow {
        mode: mode.into(),
        until,
    }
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
    /// The library to import into. With `title`, for a download that isn't on the wanted list yet.
    pub library_id: Option<i64>,
    /// The movie or show it is, when `wanted_id` isn't given.
    pub title: Option<DownloadTitle>,
}

/// A movie (TMDB id), show (TVmaze id) or album (MusicBrainz release group id).
#[derive(Debug, Clone, Deserialize, ToSchema)]
pub struct DownloadTitle {
    /// `movie`, `show` or `album`.
    pub kind: String,
    pub provider_id: String,
}

/// Where a download's files go.
#[derive(Debug, Deserialize, ToSchema)]
pub struct Destination {
    pub library_id: i64,
    pub title: DownloadTitle,
    /// Shows: the season, and the episodes (leave out for a season pack).
    pub season: Option<i64>,
    pub episodes: Option<Vec<i64>>,
}

/// The wanted entry a destination stands for, after checking it.
async fn resolve_destination(
    state: &AppState,
    library_id: Option<i64>,
    wanted_id: Option<i64>,
    title: Option<&DownloadTitle>,
    season: Option<i64>,
) -> Result<Option<(i64, Option<i64>)>, ApiError> {
    match (wanted_id, title) {
        (Some(_), Some(_)) => Err(ApiError::BadRequest(
            "give either wanted_id or title, not both".into(),
        )),
        (None, Some(title)) => {
            let library = library_id
                .ok_or_else(|| ApiError::BadRequest("choose the library the files go to".into()))?;
            if title.kind == "show" && season.is_none() {
                return Err(ApiError::BadRequest("choose the season".into()));
            }
            let wanted =
                crate::api::wanted::ensure_entry(state, &title.kind, &title.provider_id, library)
                    .await?;
            Ok(Some((wanted, Some(library))))
        }
        (Some(id), None) => {
            let kind: String = sqlx::query_scalar("SELECT kind FROM wanted WHERE id = ?")
                .bind(id)
                .fetch_optional(&state.db)
                .await?
                .ok_or_else(|| {
                    ApiError::BadRequest("wanted_id is not on the wanted list".into())
                })?;
            if let Some(library) = library_id {
                crate::api::wanted::check_library(state, library, &kind).await?;
            }
            Ok(Some((id, library_id)))
        }
        (None, None) if library_id.is_some() => Err(ApiError::BadRequest(
            "choose the movie, show or album too".into(),
        )),
        (None, None) => Ok(None),
    }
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
    /// Where imported album tracks go; empty: the default.
    pub track_template: Option<String>,
    /// Days, 1 to 365.
    pub stream_cache_days: Option<i64>,
    /// GB, 1 to 100000.
    pub stream_cache_gb: Option<i64>,
    /// "Limit speed": apply the limits below.
    pub speed_limited: Option<bool>,
    /// KB/s while limited, 0 for none.
    pub download_limit: Option<u32>,
    /// KB/s while limited, 0 for none.
    pub upload_limit: Option<u32>,
    /// Downloads running at once, 0 to 100 (0: no limit).
    pub max_active: Option<i64>,
    /// Follow the weekly speed schedule.
    pub limit_schedule: Option<bool>,
    /// 168 letters, an hour each from Monday 00:00 (server time): F full speed, L limited, O no
    /// transfer.
    pub speed_schedule: Option<String>,
    /// An absolute folder whose .torrent files are added on their own; empty: none.
    pub watch_folder: Option<String>,
    /// GB, 0 to 100000 (0: no guard).
    pub min_free_gb: Option<i64>,
    pub remove_when_done: Option<bool>,
    /// Minutes between checks of the indexers' recent releases, 5 to 1440.
    pub rss_minutes: Option<i64>,
}

fn adding(e: AddError) -> ApiError {
    match e {
        AddError::Duplicate => ApiError::Conflict(e.to_string()),
        AddError::Invalid(message) => ApiError::BadRequest(message),
        AddError::Other(e) => ApiError::Rejected(StatusCode::SERVICE_UNAVAILABLE, format!("{e:#}")),
    }
}

/// All downloads, with live progress (streams, a cache, are left out).
#[utoipa::path(operation_id = "list_downloads", get, path = "/downloads", tag = "acquisition",
    responses((status = 200, body = Downloads), (status = 403, body = crate::error::Problem)))]
pub async fn list(State(state): State<AppState>, _: Admin) -> Result<Json<Downloads>, ApiError> {
    // Streams are a cache of what played (see `acquire::stream_cache`), not downloads.
    let streams: std::collections::HashSet<i64> =
        sqlx::query_scalar("SELECT id FROM downloads WHERE purpose = 'stream'")
            .fetch_all(&state.db)
            .await?
            .into_iter()
            .collect();
    let downloads = state
        .torrents
        .list()
        .await?
        .into_iter()
        .filter(|d| !streams.contains(&d.id))
        .collect();
    let engine_error = state
        .torrents
        .error
        .lock()
        .expect("engine error lock")
        .clone();
    let settings = torrents::settings(&state.db, &state.data_dir).await?;
    let free_space = state
        .shares
        .space(&settings.folder)
        .await
        .ok()
        .map(|(_, free)| free);
    let mut port = state.torrents.port.lock().expect("port lock").clone();
    if port.port == 0 {
        port.port = settings.port;
    }
    Ok(Json(Downloads {
        engine_error,
        downloads,
        free_space,
        port,
        speed_limited: settings.speed_limited,
        low_disk: state
            .torrents
            .low_disk
            .load(std::sync::atomic::Ordering::Relaxed),
        schedule: settings
            .limit_schedule
            .then(|| schedule_now(&settings.speed_schedule, torrents::week_hour())),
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
    _: Admin,
    ApiJson(body): ApiJson<AddDownload>,
) -> Result<(StatusCode, Json<Download>), ApiError> {
    if body.protocol.as_deref() == Some("usenet") {
        return Err(ApiError::BadRequest(
            "Usenet releases need an external Usenet client, which isn't supported yet".into(),
        ));
    }
    if body.title.is_some() && body.library_id.is_none() {
        return Err(ApiError::BadRequest(
            "choose the library the files go to".into(),
        ));
    }
    let (source, torrent) =
        crate::acquire::cardigann::grab_link(&state.db, body.indexer_id, &body.link)
            .await
            .map_err(adding)?;
    // After the link resolves, so a bad link doesn't leave a new wanted entry behind.
    let destination = resolve_destination(
        &state,
        body.library_id,
        body.wanted_id,
        body.title.as_ref(),
        body.season,
    )
    .await?;
    let target = destination.map(|(wanted_id, library_id)| Target {
        wanted_id,
        season: body.season,
        episodes: body.episodes.clone().unwrap_or_default(),
        library_id,
    });
    let new = NewDownload {
        source,
        torrent,
        release_title: body.release_title,
        indexer_id: body.indexer_id,
        size: body.size,
        guid: body.guid,
        target,
        stream_for: None,
    };
    let download = state.torrents.add(new).await.map_err(adding)?;
    Ok((StatusCode::CREATED, Json(download)))
}

/// The largest `.torrent` file an upload takes.
pub const MAX_TORRENT: usize = 10 * 1024 * 1024;

/// What an uploaded `.torrent` file is, before it is added.
#[derive(Debug, Serialize, ToSchema)]
pub struct TorrentInfo {
    /// The torrent's name, usually the release name.
    pub name: String,
    pub info_hash: String,
}

/// Reads an uploaded `.torrent` file (raw bytes, up to 10 MB) without adding it, so its library can
/// be chosen first.
#[utoipa::path(operation_id = "inspect_torrent", post, path = "/downloads/torrent/inspect", tag = "acquisition",
    request_body(content = Vec<u8>, content_type = "application/x-bittorrent", description = "A .torrent file"),
    responses(
        (status = 200, body = TorrentInfo),
        (status = 400, description = "Not a torrent file", body = crate::error::Problem),
        (status = 409, description = "Already in the downloads", body = crate::error::Problem),
        (status = 413, description = "Larger than 10 MB", body = crate::error::Problem),
    ))]
pub async fn inspect(
    State(state): State<AppState>,
    _: Admin,
    body: Result<Bytes, BytesRejection>,
) -> Result<Json<TorrentInfo>, ApiError> {
    let bytes = body.map_err(|e| ApiError::Rejected(e.status(), e.body_text()))?;
    let parsed = librqbit::torrent_from_bytes(&bytes)
        .map_err(|e| ApiError::BadRequest(format!("not a torrent file: {e}")))?;
    let info_hash = parsed.info_hash.as_string();
    let present: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM downloads WHERE info_hash = ?)")
            .bind(&info_hash)
            .fetch_one(&state.db)
            .await?;
    if present {
        return Err(adding(AddError::Duplicate));
    }
    let name = parsed
        .info
        .data
        .name
        .as_ref()
        .map(|n| String::from_utf8_lossy(n.as_ref()).into_owned())
        .unwrap_or_else(|| info_hash.clone());
    Ok(Json(TorrentInfo { name, info_hash }))
}

/// Where an uploaded torrent's files go (all optional: none adds it without a library).
#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct UploadQuery {
    /// The library the files go to, with `kind` and `provider_id`.
    pub library_id: Option<i64>,
    /// `movie`, `show` or `album`.
    pub kind: Option<String>,
    /// The TMDB, TVmaze or MusicBrainz id.
    pub provider_id: Option<String>,
    /// Shows: the season.
    pub season: Option<i64>,
    /// Shows: episode numbers, comma-separated; leave out with a season for a season pack.
    pub episodes: Option<String>,
}

/// Starts a download from an uploaded `.torrent` file (its raw bytes, up to 10 MB), into a library
/// when the query names one.
#[utoipa::path(operation_id = "upload_torrent", post, path = "/downloads/torrent", tag = "acquisition", params(UploadQuery),
    request_body(content = Vec<u8>, content_type = "application/x-bittorrent", description = "A .torrent file"),
    responses(
        (status = 201, body = Download),
        (status = 400, description = "Not a torrent file, or a wrong destination", body = crate::error::Problem),
        (status = 409, description = "Already downloading", body = crate::error::Problem),
        (status = 413, description = "Larger than 10 MB", body = crate::error::Problem),
        (status = 503, description = "The engine can't run", body = crate::error::Problem),
    ))]
pub async fn upload(
    State(state): State<AppState>,
    _: Admin,
    ApiQuery(query): ApiQuery<UploadQuery>,
    body: Result<Bytes, BytesRejection>,
) -> Result<(StatusCode, Json<Download>), ApiError> {
    let bytes = body.map_err(|e| ApiError::Rejected(e.status(), e.body_text()))?;
    // A magnet, so a restart can re-add it before the engine has the file.
    let source = torrents::magnet_of(&bytes).map_err(adding)?;
    let title = match (query.kind, query.provider_id) {
        (Some(kind), Some(provider_id)) => Some(DownloadTitle { kind, provider_id }),
        (None, None) => None,
        _ => {
            return Err(ApiError::BadRequest(
                "give both kind and provider_id".into(),
            ));
        }
    };
    let episodes = query
        .episodes
        .as_deref()
        .unwrap_or("")
        .split(',')
        .map(str::trim)
        .filter(|e| !e.is_empty())
        .map(|e| e.parse::<i64>())
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| ApiError::BadRequest("episodes must be numbers, like 1,2".into()))?;
    // After the file parses, so a bad file doesn't leave a new wanted entry behind.
    let destination =
        resolve_destination(&state, query.library_id, None, title.as_ref(), query.season).await?;
    let new = NewDownload {
        source,
        torrent: Some(bytes),
        release_title: None,
        indexer_id: None,
        size: None,
        guid: None,
        target: destination.map(|(wanted_id, library_id)| Target {
            wanted_id,
            season: query.season,
            episodes,
            library_id,
        }),
        stream_for: None,
    };
    let download = state.torrents.add(new).await.map_err(adding)?;
    Ok((StatusCode::CREATED, Json(download)))
}

/// Sets, changes or clears (`null`) where a download's files go, until they are imported.
/// A finished download is imported right away.
#[utoipa::path(operation_id = "set_download_destination", put, path = "/downloads/{id}/destination", tag = "acquisition",
    params(("id" = i64, Path, description = "Download id")), request_body = Option<Destination>,
    responses(
        (status = 200, body = Download),
        (status = 400, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
        (status = 409, description = "Already imported", body = crate::error::Problem),
    ))]
pub async fn set_destination(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<Option<Destination>>,
) -> Result<Json<Download>, ApiError> {
    let (imported, completed): (Option<String>, Option<String>) =
        sqlx::query_as("SELECT imported_at, completed_at FROM downloads WHERE id = ?")
            .bind(id)
            .fetch_optional(&state.db)
            .await?
            .ok_or(ApiError::NotFound)?;
    if imported.is_some() {
        return Err(ApiError::Conflict(
            "its files are already in a library".into(),
        ));
    }
    let resolved = match &body {
        Some(d) => {
            resolve_destination(&state, Some(d.library_id), None, Some(&d.title), d.season).await?
        }
        None => None,
    };
    let episodes = body
        .as_ref()
        .and_then(|d| d.episodes.clone())
        .filter(|e| !e.is_empty())
        .map(sqlx::types::Json);
    sqlx::query(
        "UPDATE downloads SET wanted_id = ?, library_id = ?, season = ?, episodes = ?, import_error = NULL WHERE id = ?",
    )
    .bind(resolved.map(|r| r.0))
    .bind(resolved.and_then(|r| r.1))
    .bind(body.as_ref().and_then(|d| d.season))
    .bind(episodes)
    .bind(id)
    .execute(&state.db)
    .await?;
    if resolved.is_some() && completed.is_some() {
        state
            .monitor
            .request(&state, crate::acquire::monitor::Job::Import(id));
    }
    state
        .torrents
        .get(id)
        .await?
        .map(Json)
        .ok_or(ApiError::NotFound)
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
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    let (wanted, completed): (Option<i64>, Option<String>) =
        sqlx::query_as("SELECT wanted_id, completed_at FROM downloads WHERE id = ?")
            .bind(id)
            .fetch_optional(&state.db)
            .await?
            .ok_or(ApiError::NotFound)?;
    if wanted.is_none() {
        return Err(ApiError::BadRequest(
            "choose the library this download goes to first".into(),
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

/// Where a download's files will go in its library, as the import will name them; 400 with why
/// when it can't be told yet (no library chosen, its files not known yet).
#[utoipa::path(operation_id = "get_download_import_plan", get, path = "/downloads/{id}/destination", tag = "acquisition",
    params(("id" = i64, Path, description = "Download id")),
    responses((status = 200, body = crate::acquire::import::ImportPlan), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn import_plan(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<crate::acquire::import::ImportPlan>, ApiError> {
    sqlx::query_scalar::<_, i64>("SELECT id FROM downloads WHERE id = ?")
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError::NotFound)?;
    crate::acquire::import::plan_of(&state, id)
        .await
        .map(Json)
        .map_err(|e| ApiError::BadRequest(format!("{e:#}")))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct DownloadPlayback {
    /// Index from `GET /downloads/{id}/files`; the largest video when absent.
    pub file: Option<usize>,
    #[serde(flatten)]
    pub request: crate::playback::decide::PlaybackRequest,
}

fn streaming(e: torrents::StreamError) -> ApiError {
    match e {
        torrents::StreamError::NotFound => ApiError::NotFound,
        torrents::StreamError::NotReady => ApiError::Conflict(e.to_string()),
        torrents::StreamError::NoVideo => ApiError::BadRequest(e.to_string()),
        torrents::StreamError::Other(e) => {
            ApiError::Rejected(StatusCode::SERVICE_UNAVAILABLE, format!("{e:#}"))
        }
    }
}

/// A download's files, once the engine knows them.
#[utoipa::path(operation_id = "list_download_files", get, path = "/downloads/{id}/files", tag = "acquisition",
    params(("id" = i64, Path, description = "Download id")),
    responses(
        (status = 200, body = Vec<torrents::TorrentFile>),
        (status = 404, body = crate::error::Problem),
        (status = 409, description = "Still looking for peers", body = crate::error::Problem),
    ))]
pub async fn files(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Vec<torrents::TorrentFile>>, ApiError> {
    if state.torrents.get(id).await?.is_none() {
        return Err(ApiError::NotFound);
    }
    Ok(Json(
        state.torrents.torrent_files(id).await.map_err(streaming)?,
    ))
}

/// Plays a download's video while it downloads: the pieces at the playback position come first.
#[utoipa::path(operation_id = "play_download", post, path = "/downloads/{id}/playback", tag = "acquisition",
    params(("id" = i64, Path, description = "Download id")), request_body = DownloadPlayback,
    responses(
        (status = 200, body = crate::api::stream::PlaybackSession),
        (status = 400, description = "No video in this download", body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
        (status = 409, description = "Still looking for peers, or its indexer doesn't allow streaming until it has downloaded", body = crate::error::Problem),
        (status = 422, description = "This device cannot play the file", body = crate::error::Problem),
        (status = 503, description = "The start of the file hasn't arrived yet, or FFmpeg is missing", body = crate::error::Problem),
    ))]
pub async fn play(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<DownloadPlayback>,
) -> Result<Json<crate::api::stream::PlaybackSession>, ApiError> {
    // Playing an unfinished download fetches pieces out of order, which some trackers forbid.
    let forbidden: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM downloads d JOIN indexers i ON i.id = d.indexer_id
                        WHERE d.id = ? AND d.completed_at IS NULL AND NOT i.allow_streaming)",
    )
    .bind(id)
    .fetch_one(&state.db)
    .await?;
    if forbidden {
        return Err(ApiError::Conflict(
            "This indexer doesn't allow streaming: play it once it has downloaded".into(),
        ));
    }
    let (url, file) = state
        .torrents
        .prepare_stream(id, body.file)
        .await
        .map_err(streaming)?;
    let input = std::path::PathBuf::from(url);
    let mut info = crate::media::probe(&state.ffprobe, &input)
        .await
        .map_err(|e| match e {
            crate::media::ProbeError::NotInstalled(_) => ApiError::Rejected(
                StatusCode::SERVICE_UNAVAILABLE,
                "ffprobe is not available on the server".into(),
            ),
            // Usually the first pieces haven't arrived yet.
            crate::media::ProbeError::NotMedia(_) => ApiError::Rejected(
                StatusCode::SERVICE_UNAVAILABLE,
                "The start of the file hasn't downloaded yet. Try again in a moment.".into(),
            ),
            crate::media::ProbeError::Other(e) => ApiError::Internal(e),
        })?;
    // The stream URL has no extension; the container comes from the file's name.
    info.container = crate::media::container(std::path::Path::new(&file.name));
    let mut request = body.request;
    request.preferred_audio_language = current.user.audio_language.clone();
    let decision = crate::playback::decide::decide(&info, &request)
        .map_err(|message| ApiError::Rejected(StatusCode::UNPROCESSABLE_ENTITY, message))?;
    let start = request
        .start
        .unwrap_or(0.0)
        .clamp(0.0, info.duration.unwrap_or(f64::MAX).max(0.0));
    // Negative ids keep download sessions apart from library files.
    let session = state
        .transcoder
        .start(
            (current.user.id, current.session_id),
            -id,
            &input,
            &input.to_string_lossy(),
            &decision,
            start,
        )
        .await
        .map_err(crate::api::stream::starting)?;
    Ok(Json(crate::api::stream::session_response(
        &session,
        decision,
        &info,
        start,
        &[],
    )))
}

/// A download's details: files (with progress and whether each is fetched), trackers, hash, source,
/// folder and dates.
#[utoipa::path(operation_id = "get_download_details", get, path = "/downloads/{id}/details", tag = "acquisition",
    params(("id" = i64, Path, description = "Download id")),
    responses((status = 200, body = torrents::DownloadDetails), (status = 404, body = crate::error::Problem)))]
pub async fn details(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<torrents::DownloadDetails>, ApiError> {
    state
        .torrents
        .details(id)
        .await?
        .map(Json)
        .ok_or(ApiError::NotFound)
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct ChooseFiles {
    /// The files to fetch (their `index`); at least one.
    pub files: Vec<usize>,
}

/// Chooses which of a download's files are fetched; the others are skipped.
#[utoipa::path(operation_id = "choose_download_files", put, path = "/downloads/{id}/files", tag = "acquisition",
    params(("id" = i64, Path, description = "Download id")), request_body = ChooseFiles,
    responses(
        (status = 204, description = "Chosen"),
        (status = 400, description = "No file, an unknown one, or the files aren't known yet", body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    ))]
pub async fn choose_files(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<ChooseFiles>,
) -> Result<StatusCode, ApiError> {
    if state.torrents.get(id).await?.is_none() {
        return Err(ApiError::NotFound);
    }
    state
        .torrents
        .choose_files(id, &body.files)
        .await
        .map_err(adding)?;
    Ok(StatusCode::NO_CONTENT)
}

/// Checks a download's files on disk again, refetching what's missing or damaged, and asks its
/// trackers for peers.
#[utoipa::path(operation_id = "recheck_download", post, path = "/downloads/{id}/recheck", tag = "acquisition",
    params(("id" = i64, Path, description = "Download id")),
    responses((status = 204, description = "Rechecking"), (status = 404, body = crate::error::Problem)))]
pub async fn recheck(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    if state.torrents.recheck(id).await? {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError::NotFound)
    }
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct QueuePosition {
    /// 0 is first in line.
    pub position: usize,
}

/// Moves an unfinished download in the queue (which ones run when only a few run at once).
#[utoipa::path(operation_id = "set_download_position", put, path = "/downloads/{id}/position", tag = "acquisition",
    params(("id" = i64, Path, description = "Download id")), request_body = QueuePosition,
    responses((status = 204, description = "Moved"), (status = 404, description = "No such unfinished download", body = crate::error::Problem)))]
pub async fn set_position(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<QueuePosition>,
) -> Result<StatusCode, ApiError> {
    if state.torrents.set_position(id, body.position).await? {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError::NotFound)
    }
}

/// Pauses every running download.
#[utoipa::path(operation_id = "pause_all_downloads", post, path = "/downloads/pause-all", tag = "acquisition",
    responses((status = 204, description = "Paused")))]
pub async fn pause_all(State(state): State<AppState>, _: Admin) -> Result<StatusCode, ApiError> {
    state.torrents.pause_all().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Resumes every paused download.
#[utoipa::path(operation_id = "resume_all_downloads", post, path = "/downloads/resume-all", tag = "acquisition",
    responses((status = 204, description = "Resumed")))]
pub async fn resume_all(State(state): State<AppState>, _: Admin) -> Result<StatusCode, ApiError> {
    state.torrents.resume_all().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Removed {
    pub removed: usize,
}

/// Removes every download that finished, with its files in the downloads folder; libraries keep theirs.
#[utoipa::path(operation_id = "remove_finished_downloads", post, path = "/downloads/remove-finished", tag = "acquisition",
    responses((status = 200, body = Removed)))]
pub async fn remove_finished(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<Removed>, ApiError> {
    Ok(Json(Removed {
        removed: state.torrents.remove_finished().await?,
    }))
}

/// Files in the downloads folder that belong to no download and to no library.
#[derive(Debug, Serialize, ToSchema)]
pub struct Leftovers {
    pub files: Vec<Leftover>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Leftover {
    /// Below the downloads folder.
    pub path: String,
    pub size: u64,
}

/// The leftovers in the downloads folder: files no download owns, not in a library (those are
/// deleted on their own). Empty while the torrent engine isn't running.
#[utoipa::path(operation_id = "download_leftovers", get, path = "/downloads/leftovers", tag = "acquisition",
    responses((status = 200, body = Leftovers), (status = 403, body = crate::error::Problem)))]
pub async fn leftovers(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<Leftovers>, ApiError> {
    let folder = torrents::settings(&state.db, &state.data_dir).await?.folder;
    let (_, others) = crate::acquire::import::leftovers(&state).await?;
    let files = others
        .into_iter()
        .filter_map(|(path, size)| {
            let path = path
                .strip_prefix(&folder)
                .ok()?
                .to_string_lossy()
                .into_owned();
            Some(Leftover { path, size })
        })
        .collect();
    Ok(Json(Leftovers { files }))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct DeleteLeftovers {
    /// Paths below the downloads folder, as listed; any other is ignored.
    pub paths: Vec<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct DeletedLeftovers {
    pub deleted: usize,
    /// Bytes freed.
    pub freed: u64,
}

/// Deletes those of the paths given that are leftovers, then the folders they leave empty.
#[utoipa::path(operation_id = "delete_download_leftovers", delete, path = "/downloads/leftovers", tag = "acquisition",
    request_body = DeleteLeftovers,
    responses((status = 200, body = DeletedLeftovers), (status = 403, body = crate::error::Problem)))]
pub async fn delete_leftovers(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<DeleteLeftovers>,
) -> Result<Json<DeletedLeftovers>, ApiError> {
    let folder =
        std::path::PathBuf::from(torrents::settings(&state.db, &state.data_dir).await?.folder);
    // Only what the scan finds is deleted: `..` or a download's own file match nothing.
    let paths: Vec<std::path::PathBuf> = body.paths.iter().map(|p| folder.join(p)).collect();
    let (deleted, freed) = state.torrents.delete_leftovers(&paths).await?;
    Ok(Json(DeletedLeftovers { deleted, freed }))
}

/// Pauses a download.
#[utoipa::path(operation_id = "pause_download", post, path = "/downloads/{id}/pause", tag = "acquisition",
    params(("id" = i64, Path, description = "Download id")),
    responses((status = 204, description = "Paused"), (status = 404, body = crate::error::Problem)))]
pub async fn pause(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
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
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    if state.torrents.resume_download(id).await? {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError::NotFound)
    }
}

/// Removes a download grabbed for a wanted title, with its files, and searches that title again:
/// the release removed is never grabbed again for it, so the next best one is taken.
#[utoipa::path(operation_id = "replace_download", post, path = "/downloads/{id}/replace", tag = "acquisition",
    params(("id" = i64, Path, description = "Download id")),
    responses((status = 204, description = "Removed; the title is searched again"), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn replace(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    let wanted: Option<Option<i64>> = sqlx::query_scalar(
        "SELECT wanted_id FROM downloads WHERE id = ? AND coalesce(purpose, '') != 'stream'",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await?;
    let wanted = wanted.ok_or(ApiError::NotFound)?.ok_or_else(|| {
        ApiError::BadRequest("only a download grabbed for a wanted title can be replaced".into())
    })?;
    sqlx::query(
        "UPDATE grab_history SET rejected = 1
         WHERE info_hash = (SELECT lower(info_hash) FROM downloads WHERE id = ?)",
    )
    .bind(id)
    .execute(&state.db)
    .await?;
    state.torrents.remove(id, true).await?;
    state
        .monitor
        .request(&state, crate::acquire::monitor::Job::Entry(wanted));
    Ok(StatusCode::NO_CONTENT)
}

/// Makes a running download ask its trackers and the DHT for peers now.
#[utoipa::path(operation_id = "announce_download", post, path = "/downloads/{id}/announce", tag = "acquisition",
    params(("id" = i64, Path, description = "Download id")),
    responses((status = 204, description = "Announced"), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn announce(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    match state.torrents.announce(id).await? {
        None => Err(ApiError::NotFound),
        Some(false) => Err(ApiError::BadRequest(
            "only a running download can ask for peers".into(),
        )),
        Some(true) => Ok(StatusCode::NO_CONTENT),
    }
}

/// Runs an unfinished download now, past the queue's limit, without taking a slot.
#[utoipa::path(operation_id = "start_download_now", post, path = "/downloads/{id}/start-now", tag = "acquisition",
    params(("id" = i64, Path, description = "Download id")),
    responses((status = 204, description = "Running"), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn start_now(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    match state.torrents.start_now(id).await? {
        None => Err(ApiError::NotFound),
        Some(false) => Err(ApiError::BadRequest("it has finished downloading".into())),
        Some(true) => Ok(StatusCode::NO_CONTENT),
    }
}

/// Ends a download's sharing now, as a reached goal does.
#[utoipa::path(operation_id = "stop_download_sharing", post, path = "/downloads/{id}/stop-sharing", tag = "acquisition",
    params(("id" = i64, Path, description = "Download id")),
    responses((status = 204, description = "Done sharing"), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn stop_sharing(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    match state.torrents.stop_sharing(id).await? {
        None => Err(ApiError::NotFound),
        Some(false) => Err(ApiError::BadRequest("it isn't sharing".into())),
        Some(true) => Ok(StatusCode::NO_CONTENT),
    }
}

/// A download's own speed caps.
#[derive(Debug, Deserialize, ToSchema)]
pub struct DownloadLimits {
    /// KB/s, 0 to 1 000 000; null or 0: no cap of its own.
    pub download_limit: Option<i64>,
    /// KB/s, 0 to 1 000 000; null or 0: no cap of its own (its indexer's still applies).
    pub upload_limit: Option<i64>,
}

/// Sets a download's own speed caps. A running download is added again with them: its files
/// are checked first.
#[utoipa::path(operation_id = "set_download_limits", put, path = "/downloads/{id}/limits", tag = "acquisition",
    params(("id" = i64, Path, description = "Download id")), request_body = DownloadLimits,
    responses((status = 204, description = "Set"), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn set_limits(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<DownloadLimits>,
) -> Result<StatusCode, ApiError> {
    for (name, value) in [
        ("download_limit", body.download_limit),
        ("upload_limit", body.upload_limit),
    ] {
        if value.is_some_and(|k| !(0..=1_000_000).contains(&k)) {
            return Err(ApiError::BadRequest(format!(
                "{name} must be 0 to 1000000 KB/s"
            )));
        }
    }
    if state
        .torrents
        .set_limits(id, body.download_limit, body.upload_limit)
        .await?
    {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError::NotFound)
    }
}

/// A download's own sharing goal.
#[derive(Debug, Deserialize, ToSchema)]
pub struct DownloadSharing {
    /// Share ratio, 0 to 100 (0: no ratio); null with `seed_minutes` null: its indexer's goal,
    /// else the Downloads settings'.
    pub seed_ratio: Option<f64>,
    /// Minutes, 0 to 525 600 (0: no time).
    pub seed_minutes: Option<i64>,
}

/// Sets a download's own sharing goal.
#[utoipa::path(operation_id = "set_download_sharing", put, path = "/downloads/{id}/sharing", tag = "acquisition",
    params(("id" = i64, Path, description = "Download id")), request_body = DownloadSharing,
    responses((status = 204, description = "Set"), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn set_sharing(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<DownloadSharing>,
) -> Result<StatusCode, ApiError> {
    if body.seed_ratio.is_some_and(|r| !(0.0..=100.0).contains(&r)) {
        return Err(ApiError::BadRequest("seed_ratio must be 0 to 100".into()));
    }
    if body
        .seed_minutes
        .is_some_and(|m| !(0..=525_600).contains(&m))
    {
        return Err(ApiError::BadRequest(
            "seed_minutes must be 0 to 525600".into(),
        ));
    }
    if state
        .torrents
        .set_sharing(id, body.seed_ratio, body.seed_minutes)
        .await?
    {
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
    _: Admin,
    ApiPath(id): ApiPath<i64>,
    ApiQuery(query): ApiQuery<RemoveQuery>,
) -> Result<StatusCode, ApiError> {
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
    _: Admin,
) -> Result<Json<DownloadSettings>, ApiError> {
    Ok(Json(torrents::settings(&state.db, &state.data_dir).await?))
}

/// Changes download settings; the engine restarts with them.
#[utoipa::path(operation_id = "update_download_settings", put, path = "/settings/downloads", tag = "settings", request_body = UpdateDownloadSettings,
    responses((status = 200, body = DownloadSettings), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn update_settings(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<UpdateDownloadSettings>,
) -> Result<Json<DownloadSettings>, ApiError> {
    // Everything is checked first: a rejected request changes nothing.
    for (template, kind) in [
        (&body.movie_template, "movie"),
        (&body.episode_template, "show"),
        (&body.track_template, "album"),
    ] {
        if let Some(template) = template.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
            naming::check_template(template, kind).map_err(ApiError::BadRequest)?;
        }
    }
    let folder = body
        .folder
        .as_deref()
        .map(|f| std::path::Path::new(f.trim()));
    if folder.is_some_and(|f| !f.is_absolute()) {
        return Err(ApiError::BadRequest(
            "the downloads folder must be an absolute path".into(),
        ));
    }
    if body.port.is_some_and(|p| p < 1024) {
        return Err(ApiError::BadRequest("use a port from 1024 to 65535".into()));
    }
    if body.seed_ratio.is_some_and(|r| !(0.0..=100.0).contains(&r)) {
        return Err(ApiError::BadRequest("seed_ratio must be 0 to 100".into()));
    }
    if body.seed_minutes.is_some_and(|m| m < 0) {
        return Err(ApiError::BadRequest(
            "seed_minutes can't be negative".into(),
        ));
    }
    if body
        .stream_cache_days
        .is_some_and(|d| !(1..=365).contains(&d))
    {
        return Err(ApiError::BadRequest(
            "stream_cache_days must be 1 to 365".into(),
        ));
    }
    if body
        .stream_cache_gb
        .is_some_and(|g| !(1..=100_000).contains(&g))
    {
        return Err(ApiError::BadRequest(
            "stream_cache_gb must be 1 to 100000".into(),
        ));
    }
    if body.max_active.is_some_and(|m| !(0..=100).contains(&m)) {
        return Err(ApiError::BadRequest("max_active must be 0 to 100".into()));
    }
    if body
        .speed_schedule
        .as_deref()
        .is_some_and(|s| !torrents::valid_schedule(s))
    {
        return Err(ApiError::BadRequest(
            "speed_schedule needs an F, L or O for each of the week's 168 hours".into(),
        ));
    }
    if body
        .min_free_gb
        .is_some_and(|g| !(0..=100_000).contains(&g))
    {
        return Err(ApiError::BadRequest(
            "min_free_gb must be 0 to 100000".into(),
        ));
    }
    if body
        .rss_minutes
        .is_some_and(|m| !torrents::RSS_MINUTES.contains(&m))
    {
        return Err(ApiError::BadRequest("rss_minutes must be 5 to 1440".into()));
    }
    let watch = body.watch_folder.as_deref().map(str::trim);
    if let Some(path) = watch.filter(|w| !w.is_empty()) {
        let path = std::path::Path::new(path);
        if !path.is_absolute() {
            return Err(ApiError::BadRequest(
                "the watch folder must be an absolute path".into(),
            ));
        }
        if !tokio::fs::metadata(path).await.is_ok_and(|m| m.is_dir()) {
            return Err(ApiError::BadRequest(format!(
                "{} isn't a folder",
                path.display()
            )));
        }
    }
    if let Some(path) = folder {
        tokio::fs::create_dir_all(path)
            .await
            .map_err(|e| ApiError::BadRequest(format!("cannot use {}: {e}", path.display())))?;
    }

    for (key, template) in [
        (torrents::SETTING_MOVIE_TEMPLATE, &body.movie_template),
        (torrents::SETTING_EPISODE_TEMPLATE, &body.episode_template),
        (torrents::SETTING_TRACK_TEMPLATE, &body.track_template),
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
    if let Some(path) = folder {
        set_setting(
            &state.db,
            torrents::SETTING_DIR,
            Some(&path.to_string_lossy()),
        )
        .await?;
    }
    if let Some(port) = body.port {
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
        set_setting(
            &state.db,
            torrents::SETTING_SEED_RATIO,
            Some(&ratio.to_string()),
        )
        .await?;
    }
    if let Some(minutes) = body.seed_minutes {
        set_setting(
            &state.db,
            torrents::SETTING_SEED_MINUTES,
            Some(&minutes.to_string()),
        )
        .await?;
    }
    for (key, value) in [
        (torrents::SETTING_STREAM_CACHE_DAYS, body.stream_cache_days),
        (torrents::SETTING_STREAM_CACHE_GB, body.stream_cache_gb),
    ] {
        if let Some(value) = value {
            set_setting(&state.db, key, Some(&value.to_string())).await?;
        }
    }
    for (key, value) in [
        (
            torrents::SETTING_DOWNLOAD_LIMIT,
            body.download_limit.map(i64::from),
        ),
        (
            torrents::SETTING_UPLOAD_LIMIT,
            body.upload_limit.map(i64::from),
        ),
        (torrents::SETTING_MAX_ACTIVE, body.max_active),
    ] {
        if let Some(value) = value {
            set_setting(&state.db, key, Some(&value.to_string())).await?;
        }
    }
    if let Some(schedule) = &body.speed_schedule {
        set_setting(&state.db, torrents::SETTING_SPEED_SCHEDULE, Some(schedule)).await?;
    }
    for (key, on) in [
        (torrents::SETTING_LIMIT_SCHEDULE, body.limit_schedule),
        (torrents::SETTING_REMOVE_WHEN_DONE, body.remove_when_done),
    ] {
        if let Some(on) = on {
            set_setting(&state.db, key, Some(&on.to_string())).await?;
        }
    }
    if let Some(minutes) = body.rss_minutes {
        set_setting(
            &state.db,
            torrents::SETTING_RSS_MINUTES,
            Some(&minutes.to_string()),
        )
        .await?;
    }
    if let Some(gb) = body.min_free_gb {
        set_setting(
            &state.db,
            torrents::SETTING_MIN_FREE_GB,
            Some(&gb.to_string()),
        )
        .await?;
    }
    if let Some(folder) = watch {
        set_setting(
            &state.db,
            torrents::SETTING_WATCH_FOLDER,
            Some(folder).filter(|f| !f.is_empty()),
        )
        .await?;
        if !folder.is_empty() {
            // Its monitor scans the folder.
            if let Err(e) = state.torrents.start().await {
                // Saved anyway: the Downloads page shows why the engine can't run.
                tracing::warn!(error = format!("{e:#}"), "torrent engine not started");
            }
        }
    }
    if let Some(limited) = body.speed_limited {
        set_setting(
            &state.db,
            torrents::SETTING_SPEED_LIMITED,
            Some(&limited.to_string()),
        )
        .await?;
    }
    // Limits change live; the queue follows on the engine's next check.
    state.torrents.apply_limits().await?;
    if engine_changed {
        state.torrents.restart().await;
        if let Err(e) = state.torrents.resume().await {
            tracing::warn!(error = format!("{e:#}"), "downloads not resumed");
        }
    }
    Ok(Json(torrents::settings(&state.db, &state.data_dir).await?))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct TemplatePreviewInput {
    pub movie_template: Option<String>,
    pub episode_template: Option<String>,
    pub track_template: Option<String>,
}

/// Paths the templates give for a sample movie and episode (inside the library).
#[derive(Debug, Serialize, ToSchema)]
pub struct TemplatePreview {
    pub movie: Option<String>,
    pub episode: Option<String>,
    /// False when Lithium wouldn't recognize the movie at that path.
    pub movie_recognized: Option<bool>,
    /// False when Lithium wouldn't recognize the episode at that path.
    pub episode_recognized: Option<bool>,
    /// The path for a sample album track (`.flac`).
    pub track: Option<String>,
}

fn preview_path(template: &str, naming: &Naming, kind: &str) -> Result<(String, bool), ApiError> {
    naming::check_template(template, kind).map_err(ApiError::BadRequest)?;
    let path = naming::library_path(template, naming, kind);
    let recognized = naming::recognized(&path, naming, kind);
    Ok((path, recognized))
}

/// A sample album track for previews.
pub fn sample_track() -> Naming {
    Naming {
        title: "Origin of Symmetry".into(),
        year: Some(2001),
        artist: Some("Muse".into()),
        disc: Some(1),
        track: Some(1),
        track_title: Some("New Born".into()),
        ids: [(
            "musicbrainz".into(),
            "a5efd1b3-1a11-3a3f-9ae5-2e8fb0ad9a3b".into(),
        )]
        .into(),
        ..Naming::default()
    }
    .with_release("Muse - Origin of Symmetry (2001) [FLAC]")
}

/// Sample titles for previews.
pub fn sample_movie() -> Naming {
    Naming {
        title: "Dune".into(),
        year: Some(2021),
        ids: [
            ("tmdb".into(), "438631".into()),
            ("imdb".into(), "tt1160419".into()),
        ]
        .into(),
        ..Naming::default()
    }
    .with_release("Dune.2021.2160p.BluRay.x265")
}

pub fn sample_episode() -> Naming {
    Naming {
        title: "Breaking Bad".into(),
        year: Some(2008),
        season: Some(1),
        episodes: vec![2],
        episode_title: Some("Cat's in the Bag".into()),
        ids: [
            ("tvmaze".into(), "169".into()),
            ("tvdb".into(), "81189".into()),
            ("imdb".into(), "tt0903747".into()),
        ]
        .into(),
        ..Naming::default()
    }
    .with_release("Breaking.Bad.S01E02.720p.HDTV.x264")
}

/// Shows where the movie and episode templates put files, for a sample movie and episode, and
/// whether Lithium would recognize them there.
#[utoipa::path(operation_id = "preview_import_templates", post, path = "/settings/downloads/preview", tag = "settings", request_body = TemplatePreviewInput,
    responses((status = 200, body = TemplatePreview), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn preview_templates(
    _: Admin,
    ApiJson(body): ApiJson<TemplatePreviewInput>,
) -> Result<Json<TemplatePreview>, ApiError> {
    let pick = |t: &Option<String>| {
        t.as_deref()
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .map(str::to_owned)
    };
    let movie = pick(&body.movie_template)
        .map(|t| preview_path(&t, &sample_movie(), "movie"))
        .transpose()?;
    let episode = pick(&body.episode_template)
        .map(|t| preview_path(&t, &sample_episode(), "show"))
        .transpose()?;
    let track = pick(&body.track_template)
        .map(|t| {
            naming::check_template(&t, "album").map_err(ApiError::BadRequest)?;
            Ok::<_, ApiError>(format!(
                "{}.flac",
                naming::library_parts(&t, &sample_track(), "album").join("/")
            ))
        })
        .transpose()?;
    Ok(Json(TemplatePreview {
        track,
        movie_recognized: movie.as_ref().map(|m| m.1),
        episode_recognized: episode.as_ref().map(|e| e.1),
        movie: movie.map(|m| m.0),
        episode: episode.map(|e| e.0),
    }))
}

#[cfg(test)]
mod tests {
    use super::schedule_now;

    #[test]
    fn says_until_when() {
        // Limited 08:00 to 23:00 every day.
        let week: String = (0..168)
            .map(|h| {
                if (8..23).contains(&(h % 24)) {
                    'L'
                } else {
                    'F'
                }
            })
            .collect();
        let now = schedule_now(&week, 10);
        assert_eq!(
            (now.mode.as_str(), now.until.as_deref()),
            ("limited", Some("23:00"))
        );
        // Monday 23:00: full speed until Tuesday morning.
        let now = schedule_now(&week, 23);
        assert_eq!(
            (now.mode.as_str(), now.until.as_deref()),
            ("full", Some("Tue 08:00"))
        );
        // Sunday night wraps to Monday.
        assert_eq!(
            schedule_now(&week, 6 * 24 + 23).until.as_deref(),
            Some("Mon 08:00")
        );
        let off = schedule_now(&"O".repeat(168), 3);
        assert_eq!((off.mode.as_str(), off.until), ("off", None));
    }
}
