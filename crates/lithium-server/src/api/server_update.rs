//! Updating the server from About (owners and admins). How depends on how it runs: a server from
//! Lithium's archive downloads the next release's archive (signed with Lithium's update key),
//! swaps its files and starts again; the Lithium Server app is asked to update (it reads
//! `manager/state`); the desktop app's server and a Docker container update with the app or image.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use base64::Engine;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::Admin;
use crate::error::ApiError;

/// Lithium's update key: the apps' `plugins.updater.pubkey` (minisign, base64).
const UPDATE_KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDQ5MzlCMkQ5ODhDNURCQjYKUldTMjI4V0kyYkk1U1dCcEZYSzVUYW03NXNHRDR1Uy93SWxvaEUxM3k2azBUdGpVelNrNU55U28K";
/// The platform this server was built for: its archive's name.
pub const TARGET: &str = env!("LITHIUM_TARGET");
const RELEASES: &str = "https://github.com/Element-3-Labs/lithium/releases";
/// The server's program in the archive and the install folder.
const PROGRAM: &str = if cfg!(windows) {
    "lithium-server.exe"
} else {
    "lithium-server"
};

/// The Lithium Server app is asked to update now (`manager/state` says so).
pub static REQUESTED: AtomicBool = AtomicBool::new(false);
/// The new files are in place: once stopped, the process starts the new program (`main`).
static INSTALLED: AtomicBool = AtomicBool::new(false);
/// An update is downloading or being put in place: a second one waits for it.
static BUSY: AtomicBool = AtomicBool::new(false);

/// The server's version and the newer release, if any, with how this server updates.
#[derive(Debug, Serialize, ToSchema)]
pub struct ServerUpdate {
    /// The running version.
    pub version: String,
    /// The newest release when it's newer; none: up to date.
    pub latest: Option<String>,
    /// `self` (it installs the release itself), `server-app` (the Lithium Server app installs it),
    /// `desktop` (it updates with the desktop app), `docker` (pull the new image) or `manual`.
    pub how: String,
}

/// What `POST /server/update` started.
#[derive(Debug, Serialize, ToSchema)]
pub struct UpdateStarted {
    /// `restarting` (installed, the server starts again on it) or `requested` (the Lithium Server app installs it).
    pub state: String,
    /// The version being installed.
    pub version: String,
}

#[derive(Deserialize)]
struct Feed {
    version: String,
}

/// How this server updates.
pub(crate) fn how(state: &AppState) -> &'static str {
    use crate::config::DataDirSource;
    match state.config.data_dir_source {
        DataDirSource::Desktop => "desktop",
        DataDirSource::ServerApp => "server-app",
        _ if std::env::var("LITHIUM_INSTALL").as_deref() == Ok("docker")
            || Path::new("/.dockerenv").exists() =>
        {
            "docker"
        }
        // shortcut: Windows' archive is a zip and a running .exe can't be renamed over; download it by hand until both are handled.
        _ if cfg!(windows) => "manual",
        _ if install_dir().is_none() => "manual",
        _ => "self",
    }
}

/// Where the server's program and its files are (`LITHIUM_INSTALL_DIR` for tests); none for a
/// development build, which no release replaces.
/// Read once (`main` asks first): on Linux, the running program's path follows it when it's moved aside.
pub fn install_dir() -> Option<PathBuf> {
    static DIR: std::sync::OnceLock<Option<PathBuf>> = std::sync::OnceLock::new();
    DIR.get_or_init(|| {
        if let Some(dir) = std::env::var_os("LITHIUM_INSTALL_DIR") {
            return Some(dir.into());
        }
        if cfg!(debug_assertions) {
            return None;
        }
        std::env::current_exe()
            .ok()?
            .parent()
            .map(Path::to_path_buf)
    })
    .clone()
}

fn releases() -> String {
    std::env::var("LITHIUM_RELEASES_URL").unwrap_or_else(|_| RELEASES.into())
}

/// Whether `candidate` (`1.2.3`, a `v` and a `-beta` part ignored) is newer than `current`.
pub fn newer(candidate: &str, current: &str) -> bool {
    let parts = |v: &str| -> Vec<u64> {
        v.trim_start_matches('v')
            .split('-')
            .next()
            .unwrap_or_default()
            .split('.')
            .map(|p| p.parse().unwrap_or(0))
            .collect()
    };
    let (a, b) = (parts(candidate), parts(current));
    (0..a.len().max(b.len()))
        .map(|i| {
            (
                a.get(i).copied().unwrap_or(0),
                b.get(i).copied().unwrap_or(0),
            )
        })
        .find(|(x, y)| x != y)
        .is_some_and(|(x, y)| x > y)
}

fn provider_error(e: impl std::fmt::Display) -> ApiError {
    ApiError::Rejected(
        StatusCode::BAD_GATEWAY,
        format!("Lithium's releases can't be reached: {e}"),
    )
}

/// The newest release's version (its desktop update feed carries it).
async fn latest(state: &AppState) -> Result<String, ApiError> {
    let feed: Feed = state
        .metadata
        .http
        .client
        .get(format!("{}/latest/download/latest.json", releases()))
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(provider_error)?
        .json()
        .await
        .map_err(provider_error)?;
    Ok(feed.version)
}

async fn found(state: &AppState) -> Result<ServerUpdate, ApiError> {
    let version = env!("CARGO_PKG_VERSION");
    let newest = latest(state).await?;
    Ok(ServerUpdate {
        version: version.into(),
        latest: newer(&newest, version).then_some(newest),
        how: how(state).into(),
    })
}

/// Checks Lithium's releases for a newer server.
#[utoipa::path(operation_id = "check_server_update", get, path = "/server/update", tag = "server",
    responses((status = 200, body = ServerUpdate), (status = 502, body = crate::error::Problem)))]
pub async fn check(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<ServerUpdate>, ApiError> {
    Ok(Json(found(&state).await?))
}

/// Installs the newest release: this server swaps in its signed archive and starts again on it,
/// or asks the Lithium Server app to update. A desktop app's server or a container refuses (`409`).
#[utoipa::path(operation_id = "start_server_update", post, path = "/server/update", tag = "server",
    responses((status = 202, body = UpdateStarted), (status = 409, body = crate::error::Problem), (status = 502, body = crate::error::Problem)))]
pub async fn start(
    State(state): State<AppState>,
    _: Admin,
) -> Result<(StatusCode, Json<UpdateStarted>), ApiError> {
    let update = found(&state).await?;
    let Some(version) = update.latest else {
        return Err(ApiError::Conflict("the server is up to date".into()));
    };
    match update.how.as_str() {
        "server-app" => {
            REQUESTED.store(true, Ordering::SeqCst);
            return Ok((
                StatusCode::ACCEPTED,
                Json(UpdateStarted {
                    state: "requested".into(),
                    version,
                }),
            ));
        }
        "self" => {}
        "desktop" => {
            return Err(ApiError::Conflict(
                "this server updates with the Lithium app: install the app's update".into(),
            ));
        }
        "docker" => {
            return Err(ApiError::Conflict(
                "this server runs in Docker: pull the new image and recreate the container".into(),
            ));
        }
        _ => {
            return Err(ApiError::Conflict(
                "download the new version from Lithium's releases".into(),
            ));
        }
    }
    if BUSY.swap(true, Ordering::SeqCst) {
        return Err(ApiError::Conflict(
            "an update is already being installed".into(),
        ));
    }
    let installed = install(&state, &version).await;
    BUSY.store(false, Ordering::SeqCst);
    installed?;
    INSTALLED.store(true, Ordering::SeqCst);
    tracing::info!(version, "update installed: starting again");
    // After this answer has left.
    let shutdown = state.shutdown.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(500)).await;
        shutdown.notify_one();
    });
    Ok((
        StatusCode::ACCEPTED,
        Json(UpdateStarted {
            state: "restarting".into(),
            version,
        }),
    ))
}

/// Downloads this platform's archive of `version` and its signature, checks it, and puts its
/// files in place of the running ones (kept in `.update-old`).
async fn install(state: &AppState, version: &str) -> Result<(), ApiError> {
    let dir = install_dir()
        .ok_or_else(|| ApiError::Conflict("a development build doesn't update".into()))?;
    let name = format!("lithium-server-{version}-{TARGET}");
    let url = format!("{}/download/v{version}/{name}.tar.gz", releases());
    let get = |url: String| async move {
        state
            .metadata
            .http
            .client
            .get(url)
            .timeout(Duration::from_secs(600))
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(provider_error)?
            .bytes()
            .await
            .map_err(provider_error)
    };
    let signature = get(format!("{url}.sig")).await?;
    let archive = get(url).await?;
    let key = std::env::var("LITHIUM_UPDATE_KEY").unwrap_or_else(|_| UPDATE_KEY.into());
    verify(&archive, &String::from_utf8_lossy(&signature), &key).map_err(|e| {
        ApiError::Rejected(
            StatusCode::BAD_GATEWAY,
            format!("the update isn't signed by Lithium: {e}"),
        )
    })?;
    tokio::task::spawn_blocking(move || swap(&archive, &dir, &name))
        .await
        .map_err(|e| ApiError::Internal(e.into()))?
        .map_err(|e| {
            ApiError::Internal(anyhow::anyhow!("the update couldn't be put in place: {e}"))
        })
}

/// Checks a Tauri-style signature: minisign's signature and public key, each base64-encoded.
pub fn verify(data: &[u8], signature: &str, key: &str) -> Result<(), String> {
    let text = |b64: &str| -> Result<String, String> {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(b64.trim())
            .map_err(|e| e.to_string())?;
        String::from_utf8(bytes).map_err(|e| e.to_string())
    };
    let key = minisign_verify::PublicKey::decode(&text(key)?).map_err(|e| e.to_string())?;
    let signature =
        minisign_verify::Signature::decode(&text(signature)?).map_err(|e| e.to_string())?;
    key.verify(data, &signature, true)
        .map_err(|e| e.to_string())
}

/// Unpacks the archive (its one folder, `name`) beside the install and swaps each of its files
/// in; the old ones go to `.update-old`. A failure puts back what was moved.
fn swap(archive: &[u8], dir: &Path, name: &str) -> std::io::Result<()> {
    let staging = dir.join(".update-new");
    let old = dir.join(".update-old");
    for d in [&staging, &old] {
        if d.exists() {
            std::fs::remove_dir_all(d)?;
        }
        std::fs::create_dir_all(d)?;
    }
    let mut gz = flate2::read::GzDecoder::new(archive);
    let mut tar_bytes = Vec::new();
    gz.read_to_end(&mut tar_bytes)?;
    // `unpack` refuses paths that leave the folder.
    tar::Archive::new(tar_bytes.as_slice()).unpack(&staging)?;
    let new = staging.join(name);
    if !new.join(PROGRAM).is_file() {
        return Err(std::io::Error::other(format!(
            "the archive has no {name}/{PROGRAM}"
        )));
    }
    let mut moved: Vec<(PathBuf, Option<PathBuf>)> = Vec::new();
    let result = (|| {
        for entry in std::fs::read_dir(&new)? {
            let entry = entry?;
            let target = dir.join(entry.file_name());
            let kept = old.join(entry.file_name());
            let had = target.exists();
            if had {
                std::fs::rename(&target, &kept)?;
            }
            moved.push((target.clone(), had.then_some(kept)));
            std::fs::rename(entry.path(), &target)?;
        }
        Ok(())
    })();
    if result.is_err() {
        for (target, kept) in moved.into_iter().rev() {
            if let Some(kept) = kept {
                let _ = std::fs::remove_dir_all(&target).or_else(|_| std::fs::remove_file(&target));
                let _ = std::fs::rename(kept, &target);
            }
        }
    }
    let _ = std::fs::remove_dir_all(&staging);
    result
}

/// The program to start once stopped, when an update was installed: the new one.
pub fn installed_program() -> Option<PathBuf> {
    INSTALLED
        .load(Ordering::SeqCst)
        .then(|| install_dir().map(|d| d.join(PROGRAM)))
        .flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_versions_by_their_numbers() {
        assert!(newer("0.9.2", "0.9.1"));
        assert!(newer("v0.10.0", "0.9.9"));
        assert!(newer("1.0", "0.9.9"));
        assert!(!newer("0.9.1", "0.9.1"));
        assert!(!newer("0.9.0", "0.9.1"));
        assert!(!newer("0.9.1-beta", "0.9.1"));
    }
}
