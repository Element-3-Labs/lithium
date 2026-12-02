//! The server's live numbers for its overview: CPU, memory, network, torrents, playback, and how
//! many users, libraries, indexers and so on it has.

use std::sync::{LazyLock, Mutex};
use std::time::Instant;

use axum::Json;
use axum::extract::State;
use serde::Serialize;
use sysinfo::{Networks, Pid, ProcessRefreshKind, ProcessesToUpdate, RefreshKind, System};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::ApiError;
use crate::playback::decide::Method;

#[derive(Debug, Serialize, ToSchema)]
pub struct SystemStats {
    pub cpu: SystemCpu,
    pub memory: SystemMemory,
    pub network: SystemNetwork,
    pub torrents: SystemTorrents,
    pub playing: SystemPlaying,
    pub counts: SystemCounts,
    /// Seconds since the server started.
    pub uptime_seconds: u64,
    pub version: String,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct SystemCpu {
    /// The server's share of the whole machine, 0 to 100.
    pub server_percent: f32,
    /// The whole machine, 0 to 100.
    pub machine_percent: f32,
    pub cores: usize,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct SystemMemory {
    /// What the server uses, in bytes.
    pub server: u64,
    /// The machine's memory in use, and its total.
    pub used: u64,
    pub total: u64,
}

/// The machine's network interfaces (loopback left out), in bytes per second.
#[derive(Debug, Serialize, ToSchema)]
pub struct SystemNetwork {
    pub received_per_second: f64,
    pub sent_per_second: f64,
}

/// The torrent engine: speeds in bytes per second, streams included.
#[derive(Debug, Serialize, ToSchema)]
pub struct SystemTorrents {
    pub download_per_second: i64,
    pub upload_per_second: i64,
    pub downloading: i64,
    pub seeding: i64,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct SystemPlaying {
    /// Playback sessions now.
    pub sessions: i64,
    /// Of them, the ones converting video.
    pub transcoding: i64,
}

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct SystemCounts {
    pub users: i64,
    /// Of them, friends from other servers.
    pub friends: i64,
    pub libraries: i64,
    /// Of them, streaming libraries.
    pub streaming_libraries: i64,
    pub indexers: i64,
    pub indexers_enabled: i64,
    /// Downloads not finished yet (streams left out).
    pub downloads_active: i64,
    /// Wanted titles still monitored.
    pub wanted: i64,
    /// Requests waiting for an answer.
    pub requests_pending: i64,
}

/// The machine, sampled between two calls (CPU and network are measured over the time between).
struct Sampler {
    system: System,
    networks: Networks,
    at: Instant,
}

static SAMPLER: LazyLock<Mutex<Sampler>> = LazyLock::new(|| {
    let mut system = System::new_with_specifics(RefreshKind::nothing());
    system.refresh_cpu_usage();
    system.refresh_memory();
    Mutex::new(Sampler {
        system,
        networks: Networks::new_with_refreshed_list(),
        at: Instant::now(),
    })
});

fn sample() -> (SystemCpu, SystemMemory, SystemNetwork, u64) {
    let mut sampler = SAMPLER.lock().expect("system sampler");
    let pid = Pid::from_u32(std::process::id());
    let seconds = sampler.at.elapsed().as_secs_f64().max(0.001);
    sampler.at = Instant::now();
    let Sampler {
        system, networks, ..
    } = &mut *sampler;
    system.refresh_cpu_usage();
    system.refresh_memory();
    system.refresh_processes_specifics(
        ProcessesToUpdate::Some(&[pid]),
        true,
        ProcessRefreshKind::nothing().with_cpu().with_memory(),
    );
    networks.refresh(true);
    let cores = system.cpus().len().max(1);
    let process = system.process(pid);
    let (received, sent) = networks
        .iter()
        .filter(|(name, _)| !name.starts_with("lo"))
        .fold((0u64, 0u64), |(r, s), (_, data)| {
            (r + data.received(), s + data.transmitted())
        });
    (
        SystemCpu {
            // A process's usage counts each core as 100%: its share of the machine.
            server_percent: process
                .map_or(0.0, |p| p.cpu_usage() / cores as f32)
                .clamp(0.0, 100.0),
            machine_percent: system.global_cpu_usage().clamp(0.0, 100.0),
            cores,
        },
        SystemMemory {
            server: process.map_or(0, |p| p.memory()),
            used: system.used_memory(),
            total: system.total_memory(),
        },
        SystemNetwork {
            received_per_second: received as f64 / seconds,
            sent_per_second: sent as f64 / seconds,
        },
        process.map_or(0, |p| p.run_time()),
    )
}

/// The server's live numbers (admins). CPU and network are measured since the previous call:
/// ask every few seconds.
#[utoipa::path(operation_id = "system_stats", get, path = "/stats/system", tag = "stats",
    responses((status = 200, body = SystemStats), (status = 403, body = crate::error::Problem)))]
pub async fn system(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<SystemStats>, ApiError> {
    current.require_admin()?;
    let (cpu, memory, network, uptime_seconds) = tokio::task::spawn_blocking(sample)
        .await
        .map_err(anyhow::Error::from)?;
    let downloads = state.torrents.list().await?;
    let torrents = SystemTorrents {
        download_per_second: downloads.iter().map(|d| d.download_speed).sum(),
        upload_per_second: downloads.iter().map(|d| d.upload_speed).sum(),
        downloading: downloads
            .iter()
            .filter(|d| d.state == "downloading")
            .count() as i64,
        seeding: downloads.iter().filter(|d| d.state == "seeding").count() as i64,
    };
    let sessions = state.transcoder.active();
    let playing = SystemPlaying {
        sessions: sessions.len() as i64,
        transcoding: sessions
            .iter()
            .filter(|s| s.method == Method::Transcode)
            .count() as i64,
    };
    let counts: SystemCounts = sqlx::query_as(
        "SELECT
            (SELECT count(*) FROM users) AS users,
            (SELECT count(*) FROM users WHERE kind = 'remote') AS friends,
            (SELECT count(*) FROM libraries) AS libraries,
            (SELECT count(*) FROM libraries WHERE source = 'indexers') AS streaming_libraries,
            (SELECT count(*) FROM indexers) AS indexers,
            (SELECT count(*) FROM indexers WHERE enabled) AS indexers_enabled,
            (SELECT count(*) FROM downloads WHERE purpose != 'stream' AND state IN ('queued', 'downloading', 'paused')) AS downloads_active,
            (SELECT count(*) FROM wanted WHERE monitor != 'none') AS wanted,
            (SELECT count(*) FROM requests WHERE status = 'pending') AS requests_pending",
    )
    .fetch_one(&state.db)
    .await?;
    Ok(Json(SystemStats {
        cpu,
        memory,
        network,
        torrents,
        playing,
        counts,
        uptime_seconds,
        version: crate::VERSION.to_owned(),
    }))
}
