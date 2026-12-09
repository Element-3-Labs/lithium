//! What an issue report needs from the server: versions and FFmpeg for anyone signed in; stats,
//! jobs, remote access, storage and recent warnings and errors for admins.

use axum::Json;
use axum::extract::State;
use serde::Serialize;
use tokio::sync::OnceCell;
use utoipa::ToSchema;

use crate::AppState;
use crate::api::{server_settings, system};
use crate::auth::{Admin, CurrentUser};
use crate::error::ApiError;
use crate::jobs::JobList;
use crate::logbuffer::LogLine;
use crate::remote::RemoteStatus;

/// Log lines in a report: the most recent ones.
const LOG_LINES: usize = 200;

#[derive(Serialize, ToSchema)]
pub struct Diagnostics {
    pub version: String,
    pub os: String,
    pub arch: String,
    pub ffmpeg: Ffmpeg,
    /// Only for owners and admins.
    pub admin: Option<AdminDiagnostics>,
}

#[derive(Serialize, ToSchema)]
pub struct Ffmpeg {
    /// The first line of `ffmpeg -version`, or None when it doesn't run.
    pub version: Option<String>,
    pub ffprobe_works: bool,
}

#[derive(Serialize, ToSchema)]
pub struct AdminDiagnostics {
    pub stats: system::SystemStats,
    pub jobs: JobList,
    pub remote: RemoteStatus,
    pub storage: Storage,
    /// The last warnings and errors, oldest first.
    pub logs: Vec<LogLine>,
}

#[derive(Serialize, ToSchema)]
pub struct Storage {
    pub database_bytes: Option<u64>,
    /// Free space where the server keeps its data.
    pub data_free_bytes: Option<u64>,
}

pub(crate) async fn ffmpeg_version(state: &AppState) -> Option<String> {
    static VERSION: OnceCell<Option<String>> = OnceCell::const_new();
    VERSION
        .get_or_init(|| async {
            let out = tokio::process::Command::new(&state.transcoder.ffmpeg)
                .arg("-version")
                .kill_on_drop(true)
                .output();
            match tokio::time::timeout(std::time::Duration::from_secs(10), out).await {
                Ok(Ok(out)) if out.status.success() => String::from_utf8_lossy(&out.stdout)
                    .lines()
                    .next()
                    .map(str::to_owned),
                _ => None,
            }
        })
        .await
        .clone()
}

/// The server's side of an issue report (signed-in users; admins get more).
#[utoipa::path(get, path = "/diagnostics", operation_id = "diagnostics", tag = "server",
    responses((status = 200, body = Diagnostics), (status = 401, body = crate::error::Problem)))]
pub async fn diagnostics(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Diagnostics>, ApiError> {
    let ffmpeg = Ffmpeg {
        version: ffmpeg_version(&state).await,
        ffprobe_works: crate::tools::works(&state.ffprobe).await,
    };
    let admin = if current.require_admin().is_ok() {
        let Json(stats) = system::system(State(state.clone()), Admin(current.clone())).await?;
        let free = fs4::statvfs(&state.data_dir)
            .ok()
            .map(|s| s.available_space());
        Some(AdminDiagnostics {
            stats,
            jobs: state.jobs.list(),
            remote: server_settings::remote_status(&state).await?,
            storage: Storage {
                database_bytes: std::fs::metadata(
                    state.data_dir.join(crate::db::DATABASE_FILE_NAME),
                )
                .ok()
                .map(|m| m.len()),
                data_free_bytes: free,
            },
            logs: crate::logbuffer::global().last(LOG_LINES),
        })
    } else {
        None
    };
    Ok(Json(Diagnostics {
        version: crate::VERSION.to_owned(),
        os: std::env::consts::OS.to_owned(),
        arch: std::env::consts::ARCH.to_owned(),
        ffmpeg,
        admin,
    }))
}
