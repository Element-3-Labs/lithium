//! "About this server" on the overview (admins): where the data is and what it takes, how the
//! server was started, FFmpeg, and the addresses to reach it. Paths stay out of `/diagnostics`,
//! which goes into issue reports.

use std::net::IpAddr;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use axum::Json;
use axum::extract::State;
use serde::Serialize;
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::CurrentUser;
use crate::config::{DataDirSource, HardwareAcceleration};
use crate::error::ApiError;
use crate::playback::encoders::Encoders;

/// Folder sizes are walked at most this often: thumbnails can be many files.
const SIZES_FOR: Duration = Duration::from_secs(10 * 60);

#[derive(Serialize, ToSchema)]
pub struct ServerAbout {
    pub setup: AboutSetup,
    pub storage: AboutStorage,
    pub conversion: AboutConversion,
    pub addresses: AboutAddresses,
}

#[derive(Serialize, ToSchema)]
pub struct AboutSetup {
    pub version: String,
    pub os: String,
    pub arch: String,
    /// The address and port the server listens on, e.g. `0.0.0.0:8730`.
    pub listen: String,
    /// The config file read, if any.
    pub config_file: Option<String>,
    pub data_dir: String,
    pub data_dir_source: DataDirSource,
    /// Whether the server advertises itself on the local network.
    pub discovery: bool,
    pub log_level: String,
}

#[derive(Serialize, ToSchema)]
pub struct AboutStorage {
    /// Free and total space on the data folder's disk.
    pub free_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
    /// What the data folder holds, biggest first: `database`, then its folders by name.
    pub parts: Vec<StoragePart>,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct StoragePart {
    pub name: String,
    pub bytes: u64,
}

#[derive(Serialize, ToSchema)]
pub struct AboutConversion {
    pub ffmpeg: String,
    /// The first line of `ffmpeg -version`, or None when it doesn't run.
    pub ffmpeg_version: Option<String>,
    pub ffprobe: String,
    pub ffprobe_works: bool,
    /// `auto` (hardware encoders when there are) or `none`.
    pub hardware_acceleration: String,
    pub encoders: Encoders,
    pub max_transcodes: usize,
}

#[derive(Serialize, ToSchema)]
pub struct AboutAddresses {
    /// Where apps on the local network reach the server: none when it listens on this machine only
    /// or has no network.
    pub local: Vec<String>,
    pub server_id: String,
    pub remote_enabled: bool,
}

/// A file's size, or a folder's files added up. Links aren't followed.
fn size(path: &Path) -> u64 {
    match std::fs::symlink_metadata(path) {
        Ok(m) if m.is_dir() => std::fs::read_dir(path)
            .map(|entries| entries.flatten().map(|e| size(&e.path())).sum())
            .unwrap_or(0),
        Ok(m) if m.is_file() => m.len(),
        _ => 0,
    }
}

/// The data folder's parts: database files together, everything else by its top-level name.
fn sizes(data_dir: &Path) -> Vec<StoragePart> {
    let mut parts: Vec<StoragePart> = Vec::new();
    let Ok(entries) = std::fs::read_dir(data_dir) else {
        return parts;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let bytes = size(&entry.path());
        let name = if name.starts_with(crate::db::DATABASE_FILE_NAME) {
            "database".to_owned()
        } else if entry.path().is_dir() {
            name
        } else {
            "other".to_owned()
        };
        match parts.iter_mut().find(|p| p.name == name) {
            Some(part) => part.bytes += bytes,
            None => parts.push(StoragePart { name, bytes }),
        }
    }
    parts.retain(|p| p.bytes > 0);
    parts.sort_by_key(|p| std::cmp::Reverse(p.bytes));
    parts
}

pub(crate) async fn cached_sizes(data_dir: &Path) -> Result<Vec<StoragePart>, ApiError> {
    static CACHE: Mutex<Option<(Instant, PathBuf, Vec<StoragePart>)>> = Mutex::new(None);
    if let Some((at, dir, parts)) = &*CACHE.lock().unwrap()
        && dir == data_dir
        && at.elapsed() < SIZES_FOR
    {
        return Ok(parts.clone());
    }
    let dir = data_dir.to_path_buf();
    let parts = tokio::task::spawn_blocking(move || sizes(&dir))
        .await
        .map_err(anyhow::Error::from)?;
    *CACHE.lock().unwrap() = Some((Instant::now(), data_dir.to_path_buf(), parts.clone()));
    Ok(parts)
}

/// The address this machine uses on its network: the one its outgoing traffic leaves from.
/// Connecting a UDP socket only picks the route; nothing is sent.
fn primary_ip() -> Option<IpAddr> {
    let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("192.0.2.1:9").ok()?;
    Some(socket.local_addr().ok()?.ip()).filter(|ip| !ip.is_loopback() && !ip.is_unspecified())
}

/// Where apps on the network reach the server; none when it listens on this machine only.
fn local_addresses(host: IpAddr, port: u16, primary: Option<IpAddr>) -> Vec<String> {
    let ip = if host.is_loopback() {
        None
    } else if host.is_unspecified() {
        primary
    } else {
        Some(host)
    };
    ip.map(|ip| format!("http://{}", std::net::SocketAddr::new(ip, port)))
        .into_iter()
        .collect()
}

/// About this server: data folder, setup, FFmpeg and addresses (admins).
#[utoipa::path(operation_id = "server_about", get, path = "/stats/server", tag = "stats",
    responses((status = 200, body = ServerAbout), (status = 403, body = crate::error::Problem)))]
pub async fn about(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<ServerAbout>, ApiError> {
    current.require_admin()?;
    let config = &state.config;
    let disk = fs4::statvfs(&state.data_dir).ok();
    let path = |p: &Path| p.to_string_lossy().into_owned();
    Ok(Json(ServerAbout {
        setup: AboutSetup {
            version: crate::VERSION.to_owned(),
            os: std::env::consts::OS.to_owned(),
            arch: std::env::consts::ARCH.to_owned(),
            listen: std::net::SocketAddr::new(config.host, config.port).to_string(),
            config_file: config.config_file.as_deref().map(path),
            data_dir: path(&state.data_dir),
            data_dir_source: config.data_dir_source,
            discovery: config.discovery,
            log_level: config.log.clone(),
        },
        storage: AboutStorage {
            free_bytes: disk.as_ref().map(|d| d.available_space()),
            total_bytes: disk.as_ref().map(|d| d.total_space()),
            parts: cached_sizes(&state.data_dir).await?,
        },
        conversion: AboutConversion {
            ffmpeg: path(&state.transcoder.ffmpeg),
            ffmpeg_version: crate::api::diagnostics::ffmpeg_version(&state).await,
            ffprobe: path(&state.ffprobe),
            ffprobe_works: crate::tools::works(&state.ffprobe).await,
            hardware_acceleration: match config.hardware_acceleration {
                HardwareAcceleration::Auto => "auto",
                HardwareAcceleration::None => "none",
            }
            .to_owned(),
            encoders: state.transcoder.encoders().await.clone(),
            max_transcodes: config.max_transcodes,
        },
        addresses: AboutAddresses {
            local: local_addresses(config.host, config.port, primary_ip()),
            server_id: state.identity.server_id.clone(),
            remote_enabled: crate::remote::enabled(&state.db).await?,
        },
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn database_files_count_together_and_parts_go_biggest_first() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("lithium.db"), [0; 10]).unwrap();
        std::fs::write(dir.path().join("lithium.db-wal"), [0; 5]).unwrap();
        std::fs::create_dir_all(dir.path().join("images/people")).unwrap();
        std::fs::write(dir.path().join("images/a.jpg"), [0; 20]).unwrap();
        std::fs::write(dir.path().join("images/people/b.jpg"), [0; 20]).unwrap();
        std::fs::create_dir(dir.path().join("transcode")).unwrap();
        std::fs::write(dir.path().join("identity.key"), [0; 3]).unwrap();
        let parts: Vec<(String, u64)> = sizes(dir.path())
            .into_iter()
            .map(|p| (p.name, p.bytes))
            .collect();
        assert_eq!(
            parts,
            [
                ("images".into(), 40),
                ("database".into(), 15),
                ("other".into(), 3)
            ]
        );
    }

    #[test]
    fn local_addresses_follow_the_listen_address() {
        let lan = "192.168.1.4".parse().ok();
        assert!(local_addresses("127.0.0.1".parse().unwrap(), 8730, lan).is_empty());
        assert_eq!(
            local_addresses("0.0.0.0".parse().unwrap(), 8730, lan),
            ["http://192.168.1.4:8730"]
        );
        assert_eq!(
            local_addresses("10.0.0.2".parse().unwrap(), 8730, lan),
            ["http://10.0.0.2:8730"]
        );
        assert!(local_addresses("0.0.0.0".parse().unwrap(), 8730, None).is_empty());
    }
}
