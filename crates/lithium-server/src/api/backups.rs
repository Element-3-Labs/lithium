//! Server backups (owner): settings, the backups at the destination, back up now, verify,
//! download, delete; and restoring a whole server, also open on a server with no owner yet.

use std::path::{Path, PathBuf};

use axum::Json;
use axum::body::Body;
use axum::extract::{FromRequestParts, State};
use axum::http::request::Parts;
use axum::http::{HeaderMap, StatusCode, header};
use futures_util::TryStreamExt;
use serde::{Deserialize, Serialize};
use tokio::io::AsyncWriteExt;
use utoipa::ToSchema;

use crate::AppState;
use crate::api::media_downloads::DownloadLink;
use crate::api::server_about::StoragePart;
use crate::auth::{self, CurrentUser, Role};
use crate::backup::archive::{Manifest, OpenError};
use crate::backup::restore::{self, Inspection, Remap};
use crate::backup::{self, LastRun, Listed, Settings, dest};
use crate::error::{ApiError, ApiJson, ApiPath};

/// Backups hold every stored password and the server's key: for the people who manage the
/// server (owner and admins), signed in on a device (not an API token).
/// An owner or admin signed in on a device, or the app that manages this server (its launch
/// secret, from this computer: `api::manager`). The routes sit outside the sign-in layer for that.
pub struct BackupManager;

impl FromRequestParts<AppState> for BackupManager {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, ApiError> {
        if crate::api::manager::is_manager(state, &parts.extensions, &parts.headers) {
            return Ok(Self);
        }
        let token = auth::request_token(&parts.headers).ok_or(ApiError::Unauthorized)?;
        let current = auth::resolve_session(&state.db, token)
            .await?
            .ok_or(ApiError::Unauthorized)?;
        require_manager(&current).map(|()| Self)
    }
}

/// Who may restore: the managing app, anyone while the server has no account (as setup), else
/// an owner or admin with a device session (an API token can't replace a server).
pub struct Restorer;

impl FromRequestParts<AppState> for Restorer {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, ApiError> {
        if crate::api::manager::is_manager(state, &parts.extensions, &parts.headers) {
            return Ok(Self);
        }
        may_restore(state, &parts.headers).await.map(|()| Self)
    }
}

fn require_manager(current: &CurrentUser) -> Result<(), ApiError> {
    match (current.user.role, current.scope) {
        (Role::Owner | Role::Admin, None) => Ok(()),
        _ => Err(ApiError::Forbidden),
    }
}

#[derive(Debug, Serialize, ToSchema)]
pub struct BackupState {
    pub settings: Settings,
    /// A password protects new backups.
    pub has_password: bool,
    /// The destination's password or key is saved.
    pub has_secret: bool,
    pub last: Option<LastRun>,
    /// When the last successful backup ended (RFC 3339).
    pub last_ok: Option<String>,
    /// The next scheduled backup (local time, `YYYY-MM-DDTHH:MM:SS`); none when off.
    pub next: Option<String>,
    /// A backup runs now.
    pub running: bool,
    /// The data folder's parts and their sizes (`database`, `subtitles`, `torrents`, `images`,
    /// `thumbnails`, …).
    pub sizes: Vec<StoragePart>,
    /// The default folder, inside the data folder.
    pub default_folder: String,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct UpdateBackups {
    pub settings: Settings,
    /// The backup password: absent keeps it, empty removes it.
    pub password: Option<String>,
    /// The destination's password or key: absent keeps it, empty removes it.
    pub secret: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct TestDestination {
    pub destination: dest::Config,
    /// Absent: the saved one.
    pub secret: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Tested {
    /// For SFTP: the server's key, to save with the destination (`host_key`) so later backups
    /// trust only that server.
    pub host_key: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Started {
    /// The job on the Activity page.
    pub job: String,
}

async fn read(state: &AppState) -> Result<BackupState, ApiError> {
    let settings = backup::settings(state).await?;
    let next = settings
        .schedule
        .next_due(chrono::Local::now().naive_local())
        .map(|t| t.format("%Y-%m-%dT%H:%M:%S").to_string());
    Ok(BackupState {
        has_password: backup::has_password(state).await?,
        has_secret: backup::has_dest_secret(state).await?,
        last: backup::last_run(&state.db).await?,
        last_ok: backup::last_ok(&state.db).await?.map(|t| t.to_rfc3339()),
        next,
        running: backup::running(),
        sizes: crate::api::server_about::cached_sizes(&state.data_dir).await?,
        default_folder: Settings::default_for(&state.data_dir)
            .destination
            .folder()
            .unwrap_or_default(),
        settings,
    })
}

/// Backup settings, the last run and the next one.
#[utoipa::path(
    operation_id = "get_backup_settings",
    get,
    path = "/server/backups/settings",
    tag = "backups",
    responses((status = 200, body = BackupState), (status = 403, body = crate::error::Problem))
)]
pub async fn get_settings(
    State(state): State<AppState>,
    _: BackupManager,
) -> Result<Json<BackupState>, ApiError> {
    Ok(Json(read(&state).await?))
}

/// Saves the backup settings and secrets.
#[utoipa::path(
    operation_id = "put_backup_settings",
    put,
    path = "/server/backups/settings",
    tag = "backups",
    request_body = UpdateBackups,
    responses(
        (status = 200, body = BackupState),
        (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
    )
)]
pub async fn put_settings(
    State(state): State<AppState>,
    _: BackupManager,
    ApiJson(body): ApiJson<UpdateBackups>,
) -> Result<Json<BackupState>, ApiError> {
    let settings = body.settings;
    if !settings.schedule.valid() {
        return Err(ApiError::BadRequest(
            "the hour or the day isn't valid".into(),
        ));
    }
    if !(1..=1000).contains(&settings.keep) {
        return Err(ApiError::BadRequest(
            "keep between 1 and 1000 backups".into(),
        ));
    }
    settings
        .destination
        .validate()
        .map_err(|e| ApiError::BadRequest(e.to_string()))?;
    backup::save(
        &state,
        &settings,
        body.password.as_deref(),
        body.secret.as_deref(),
    )
    .await?;
    Ok(Json(read(&state).await?))
}

/// Checks the server can write, list and delete at a destination (nothing is saved).
#[utoipa::path(
    operation_id = "test_backup_destination",
    post,
    path = "/server/backups/test",
    tag = "backups",
    request_body = TestDestination,
    responses(
        (status = 200, description = "It works", body = Tested),
        (status = 400, description = "It doesn't, and why", body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
    )
)]
pub async fn test_destination(
    State(state): State<AppState>,
    _: BackupManager,
    ApiJson(body): ApiJson<TestDestination>,
) -> Result<Json<Tested>, ApiError> {
    let secret = match body.secret {
        Some(secret) => Some(secret),
        None => backup::dest_secret(&state).await?,
    };
    let tested = async {
        dest::open_with(&state, &body.destination, secret.as_deref())
            .await?
            .test()
            .await
    }
    .await;
    let host_key = tested.map_err(|e| ApiError::BadRequest(format!("{e:#}")))?;
    Ok(Json(Tested { host_key }))
}

/// The backups at the destination, newest first.
#[utoipa::path(
    operation_id = "list_backups",
    get,
    path = "/server/backups",
    tag = "backups",
    responses(
        (status = 200, body = Vec<Listed>),
        (status = 400, description = "The destination can't be read", body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
    )
)]
pub async fn list(
    State(state): State<AppState>,
    _: BackupManager,
) -> Result<Json<Vec<Listed>>, ApiError> {
    Ok(Json(
        backup::list(&state)
            .await
            .map_err(|e| ApiError::BadRequest(format!("{e:#}")))?,
    ))
}

/// Backs up now; the run shows on the Activity page.
#[utoipa::path(
    operation_id = "back_up",
    post,
    path = "/server/backups",
    tag = "backups",
    responses(
        (status = 202, body = Started),
        (status = 403, body = crate::error::Problem),
        (status = 409, description = "A backup runs already", body = crate::error::Problem),
    )
)]
pub async fn back_up(
    State(state): State<AppState>,
    _: BackupManager,
) -> Result<(StatusCode, Json<Started>), ApiError> {
    let job = backup::start(&state, backup::Reason::Asked)
        .ok_or_else(|| ApiError::Conflict("A backup is already running.".into()))?;
    Ok((StatusCode::ACCEPTED, Json(Started { job })))
}

fn checked_name(name: &str) -> Result<(), ApiError> {
    if backup::is_backup(name) && !name.contains("..") && !name.contains('\\') {
        Ok(())
    } else {
        Err(ApiError::NotFound)
    }
}

/// Maps why a backup can't be opened: a needed password is 409, so apps can ask for it.
fn open_error(e: OpenError) -> ApiError {
    match e {
        OpenError::PasswordNeeded => ApiError::Conflict(e.to_string()),
        OpenError::Io(e) => ApiError::Internal(e.into()),
        e => ApiError::BadRequest(e.to_string()),
    }
}

/// Checks a backup whole without restoring it.
#[utoipa::path(
    operation_id = "verify_backup",
    post,
    path = "/server/backups/{name}/verify",
    tag = "backups",
    params(("name" = String, Path, description = "The backup's file name")),
    responses(
        (status = 200, description = "The backup is good", body = Manifest),
        (status = 400, description = "It isn't, and why", body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
        (status = 409, description = "It needs a password, and none is saved", body = crate::error::Problem),
    )
)]
pub async fn verify(
    State(state): State<AppState>,
    _: BackupManager,
    ApiPath(name): ApiPath<String>,
) -> Result<Json<Manifest>, ApiError> {
    checked_name(&name)?;
    let local = backup::fetch(&state, &name)
        .await
        .map_err(|e| ApiError::BadRequest(format!("{e:#}")))?;
    let verified = backup::verify(&state, &local).await;
    let _ = std::fs::remove_file(&local);
    Ok(Json(verified.map_err(open_error)?))
}

/// Gives a link to download a backup.
#[utoipa::path(
    operation_id = "download_backup",
    post,
    path = "/server/backups/{name}/download",
    tag = "backups",
    params(("name" = String, Path, description = "The backup's file name")),
    responses(
        (status = 200, body = DownloadLink),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn download(
    State(state): State<AppState>,
    _: BackupManager,
    ApiPath(name): ApiPath<String>,
) -> Result<Json<DownloadLink>, ApiError> {
    checked_name(&name)?;
    let settings = backup::settings(&state).await?;
    let destination = dest::open(&state, &settings.destination).await?;
    let path = match destination.path_of(&name) {
        Some(path) => path,
        None => backup::fetch(&state, &name)
            .await
            .map_err(|e| ApiError::BadRequest(format!("{e:#}")))?
            .to_string_lossy()
            .into_owned(),
    };
    let size = state
        .shares
        .stat(&path)
        .await
        .map_err(|_| ApiError::NotFound)?
        .size;
    let token = state.media_downloads.file(name.clone(), path);
    Ok(Json(DownloadLink {
        url: format!("/api/v1/download/{token}"),
        name,
        size: size as i64,
        files: 1,
    }))
}

/// Deletes a backup from the destination.
#[utoipa::path(
    operation_id = "delete_backup",
    delete,
    path = "/server/backups/{name}",
    tag = "backups",
    params(("name" = String, Path, description = "The backup's file name")),
    responses(
        (status = 204),
        (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn delete(
    State(state): State<AppState>,
    _: BackupManager,
    ApiPath(name): ApiPath<String>,
) -> Result<StatusCode, ApiError> {
    checked_name(&name)?;
    let settings = backup::settings(&state).await?;
    dest::open(&state, &settings.destination)
        .await?
        .delete(&name)
        .await
        .map_err(|e| ApiError::BadRequest(format!("{e:#}")))?;
    Ok(StatusCode::NO_CONTENT)
}

// ---- Restore: the owner's, or anyone's while the server has no owner (as setup is) ----

/// A server with no account yet can be restored by whoever sets it up; otherwise the owner, with
/// a device session (an API token can't replace a server).
async fn may_restore(state: &AppState, headers: &HeaderMap) -> Result<(), ApiError> {
    let users: i64 = sqlx::query_scalar("SELECT count(*) FROM users")
        .fetch_one(&state.db)
        .await?;
    if users == 0 {
        return Ok(());
    }
    let token = auth::request_token(headers).ok_or(ApiError::Unauthorized)?;
    let current = auth::resolve_session(&state.db, token)
        .await?
        .ok_or(ApiError::Unauthorized)?;
    require_manager(&current)
}

/// Which backup to inspect: one at the destination (`name`), a file the server can read (`path`),
/// or, with neither, the file uploaded last (`PUT /server/restore/upload`).
#[derive(Debug, Deserialize, ToSchema)]
pub struct InspectRequest {
    pub name: Option<String>,
    /// A local path or `smb://…`.
    pub path: Option<String>,
    /// For an encrypted backup.
    pub password: Option<String>,
}

/// Unpacks and checks a backup for restoring: what it holds, and which of its library folders
/// this server can reach.
#[utoipa::path(
    operation_id = "inspect_restore",
    post,
    path = "/server/restore/inspect",
    tag = "backups",
    security((), ("bearer" = [])),
    request_body = InspectRequest,
    responses(
        (status = 200, body = Inspection),
        (status = 400, description = "Not a backup, damaged, newer, or the wrong password", body = crate::error::Problem),
        (status = 401, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 409, description = "It needs a password", body = crate::error::Problem),
    )
)]
pub async fn inspect(
    State(state): State<AppState>,
    _: Restorer,
    ApiJson(body): ApiJson<InspectRequest>,
) -> Result<Json<Inspection>, ApiError> {
    let file: PathBuf = match (&body.name, &body.path) {
        (Some(name), _) => {
            checked_name(name)?;
            backup::fetch(&state, name)
                .await
                .map_err(|e| ApiError::BadRequest(format!("{e:#}")))?
        }
        (None, Some(path)) => readable(&state, path).await?,
        (None, None) => restore::upload(&state.data_dir),
    };
    if !file.is_file() {
        return Err(ApiError::BadRequest(
            "Upload or choose a backup first.".into(),
        ));
    }
    let inspected = restore::inspect(&state, &file, body.password.as_deref()).await;
    // Only the copies made here go; an upload stays until it's restored or replaced.
    if body.name.is_some() || body.path.as_deref().is_some_and(crate::share::is_share) {
        let _ = std::fs::remove_file(&file);
    }
    Ok(Json(inspected.map_err(open_error)?))
}

/// A backup file named by path: local as it is, a share's copied here first.
async fn readable(state: &AppState, path: &str) -> Result<PathBuf, ApiError> {
    let name = path.rsplit(['/', '\\']).next().unwrap_or_default();
    if !name.ends_with(".zip") {
        return Err(ApiError::BadRequest(
            "Choose a backup (a .zip file).".into(),
        ));
    }
    if !crate::share::is_share(path) {
        if !Path::new(path).is_absolute() {
            return Err(ApiError::BadRequest("Give the backup's full path.".into()));
        }
        return Ok(PathBuf::from(path));
    }
    let local = backup::temp_dir(&state.data_dir)
        .map_err(anyhow::Error::from)?
        .join("restore-from-share.zip");
    let parent = crate::share::parent(path);
    let folder = dest::Config::Folder { path: parent };
    dest::open(state, &folder)
        .await?
        .fetch(name, &local)
        .await
        .map_err(|e| ApiError::BadRequest(format!("{e:#}")))?;
    Ok(local)
}

/// Receives a backup file to restore, streamed to disk.
#[utoipa::path(
    operation_id = "upload_restore",
    put,
    path = "/server/restore/upload",
    tag = "backups",
    security((), ("bearer" = [])),
    request_body(content = Vec<u8>, content_type = "application/zip"),
    responses(
        (status = 204, description = "Received"),
        (status = 400, body = crate::error::Problem),
        (status = 401, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 507, description = "Not enough free space", body = crate::error::Problem),
    )
)]
pub async fn upload(
    State(state): State<AppState>,
    _: Restorer,
    headers: HeaderMap,
    body: Body,
) -> Result<StatusCode, ApiError> {
    let target = restore::upload(&state.data_dir);
    let dir = target.parent().expect("in the restore folder");
    tokio::fs::create_dir_all(dir)
        .await
        .map_err(anyhow::Error::from)?;
    let length: Option<u64> = headers
        .get(header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok());
    // Room for the file, and for it unpacked next to it.
    let free = backup::free_space(dir).map_err(anyhow::Error::from)?;
    if let Some(length) = length
        && length.saturating_mul(3) > free
    {
        return Err(ApiError::Rejected(
            StatusCode::INSUFFICIENT_STORAGE,
            format!(
                "Not enough free space on the server: the backup needs about {} MB, {} MB are free.",
                length.saturating_mul(3) / 1_000_000,
                free / 1_000_000
            ),
        ));
    }
    let partial = target.with_extension("partial");
    let written = async {
        let mut file = tokio::fs::File::create(&partial).await?;
        let mut stream = body.into_data_stream().map_err(std::io::Error::other);
        while let Some(chunk) = stream.try_next().await? {
            file.write_all(&chunk).await?;
        }
        file.flush().await?;
        tokio::fs::rename(&partial, &target).await
    }
    .await;
    if let Err(e) = written {
        let _ = tokio::fs::remove_file(&partial).await;
        return Err(ApiError::BadRequest(format!("The upload stopped: {e}")));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct ApplyRequest {
    /// New places for library folders missing on this machine.
    #[serde(default)]
    pub remaps: Vec<Remap>,
}

/// Restores the inspected backup: the server restarts with it (exit code 75), keeping its
/// current files in a `before-restore` folder.
#[utoipa::path(
    operation_id = "apply_restore",
    post,
    path = "/server/restore/apply",
    tag = "backups",
    security((), ("bearer" = [])),
    request_body = ApplyRequest,
    responses(
        (status = 202, description = "Restarting to finish"),
        (status = 400, body = crate::error::Problem),
        (status = 401, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
    )
)]
pub async fn apply(
    State(state): State<AppState>,
    _: Restorer,
    ApiJson(body): ApiJson<ApplyRequest>,
) -> Result<StatusCode, ApiError> {
    restore::apply(&state, &body.remaps)
        .await
        .map_err(|e| match e {
            restore::ApplyError::Other(e) => ApiError::Internal(e),
            e => ApiError::BadRequest(e.to_string()),
        })?;
    let _ = std::fs::remove_file(restore::upload(&state.data_dir));
    Ok(StatusCode::ACCEPTED)
}
