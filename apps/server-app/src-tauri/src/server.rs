//! The server this app runs: started with the settings' flags and a per-launch manager secret,
//! watched (restarted after a crash, waiting longer each time), and stopped gracefully through
//! its manager endpoint, which works on every OS (Windows has no SIGTERM for a child).
//! Every change goes to the window and the tray as a `server-state` event.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::net::{TcpListener, UdpSocket};
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::settings::{Settings, default_data_dir};

/// How long the server may take to answer after starting (a first start creates its database).
const START_TIMEOUT: Duration = Duration::from_secs(60);
/// How long a graceful stop may take before the process is killed (the server drains for 10 s).
const STOP_TIMEOUT: Duration = Duration::from_secs(15);
/// A server that ran this long has its crash count reset.
const STABLE: Duration = Duration::from_secs(10 * 60);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    Stopped,
    Starting,
    Running,
    Stopping,
    /// It asked to be started again (exit code 75, after a restore).
    Restarting,
    Crashed,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub phase: Phase,
    pub port: u16,
    pub version: Option<String>,
    /// The server has no owner yet: the main action opens the setup wizard.
    pub needs_setup: bool,
    /// Where other devices reach it (empty when it isn't shared).
    pub addresses: Vec<String>,
    pub error: Option<String>,
    /// A free port to suggest when the chosen one is taken.
    pub suggested_port: Option<u16>,
    /// Seconds until the next restart after a crash.
    pub restart_in: Option<u64>,
}

/// What the server is busy with (its manager endpoint).
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Busy {
    pub streams: i64,
    pub transcodes: usize,
    /// An admin asked for the update from About (servers before 0.9.3 don't say).
    #[serde(default)]
    pub update_requested: bool,
}

pub struct Server {
    inner: Mutex<Inner>,
    client: reqwest::Client,
}

struct Inner {
    child: Option<Child>,
    secret: String,
    snapshot: Snapshot,
    /// Whether it should run: an exit while true is a crash.
    wanted: bool,
    failures: u32,
    started_at: Option<Instant>,
    /// Bumped by every start and stop, so a pending restart from before doesn't run.
    generation: u64,
}

impl Default for Server {
    fn default() -> Self {
        Self {
            inner: Mutex::new(Inner {
                child: None,
                secret: String::new(),
                snapshot: Snapshot {
                    phase: Phase::Stopped,
                    port: crate::settings::DEFAULT_PORT,
                    version: None,
                    needs_setup: false,
                    addresses: Vec::new(),
                    error: None,
                    suggested_port: None,
                    restart_in: None,
                },
                wanted: false,
                failures: 0,
                started_at: None,
                generation: 0,
            }),
            client: reqwest::Client::builder()
                .timeout(Duration::from_secs(3))
                .build()
                .unwrap_or_default(),
        }
    }
}

/// A failed request to the server: the HTTP status (0: no answer) and what to show.
#[derive(Debug, Serialize)]
pub struct ApiFailure {
    pub status: u16,
    pub message: String,
}

impl ApiFailure {
    fn new(status: u16, message: impl Into<String>) -> Self {
        Self {
            status,
            message: message.into(),
        }
    }
}

/// What the window may ask of the server: backups, restore and the background jobs.
fn reachable(path: &str) -> bool {
    [
        "/server/backups",
        "/server/restore",
        "/manager/activity",
        "/manager/jobs",
    ]
    .iter()
    .any(|root| {
        path.strip_prefix(root)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
    }) && !path.contains("..")
}

/// The exit code the server uses to ask to be started again (a restore finishes at start).
const RESTART_CODE: i32 = 75;

/// Whether an exit was the server asking to be started again, rather than a crash.
pub fn asked_restart(code: Option<i32>) -> bool {
    code == Some(RESTART_CODE)
}

/// Waits before the `failures`th restart in a row; None after three: it stays stopped.
pub fn backoff(failures: u32) -> Option<Duration> {
    match failures {
        1 => Some(Duration::from_secs(2)),
        2 => Some(Duration::from_secs(10)),
        3 => Some(Duration::from_secs(60)),
        _ => None,
    }
}

impl Server {
    pub fn snapshot(&self) -> Snapshot {
        self.lock().snapshot.clone()
    }

    /// A start asked for by the person begins a new count of crashes.
    pub fn reset_failures(&self) {
        self.lock().failures = 0;
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        // A panic while holding the lock leaves plain data: keep going with it.
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn update(&self, app: &AppHandle, change: impl FnOnce(&mut Snapshot)) {
        let snapshot = {
            let mut inner = self.lock();
            change(&mut inner.snapshot);
            inner.snapshot.clone()
        };
        publish(app, &snapshot);
    }

    fn base(&self) -> String {
        format!("http://127.0.0.1:{}/api/v1", self.lock().snapshot.port)
    }

    /// Starts the server, unless it runs already; returns once it answers.
    pub async fn start(&self, app: &AppHandle) -> Result<(), String> {
        let settings = crate::settings(app);
        let generation = {
            let mut inner = self.lock();
            if let Some(child) = inner.child.as_mut()
                && child.try_wait().ok().flatten().is_none()
            {
                return Ok(());
            }
            if port_taken(settings.share, settings.port) {
                let message = format!("Port {} is in use by another program.", settings.port);
                inner.snapshot = Snapshot {
                    phase: Phase::Stopped,
                    port: settings.port,
                    error: Some(message.clone()),
                    suggested_port: free_port(),
                    ..inner.snapshot.clone()
                };
                inner.wanted = false;
                let snapshot = inner.snapshot.clone();
                drop(inner);
                publish(app, &snapshot);
                return Err(message);
            }
            let secret = new_secret()?;
            let child = spawn(app, &settings, &secret)?;
            inner.child = Some(child);
            inner.secret = secret;
            inner.wanted = true;
            inner.generation += 1;
            inner.started_at = Some(Instant::now());
            inner.snapshot = Snapshot {
                phase: Phase::Starting,
                port: settings.port,
                version: None,
                needs_setup: false,
                addresses: Vec::new(),
                error: None,
                suggested_port: None,
                restart_in: None,
            };
            inner.generation
        };
        publish(app, &self.snapshot());

        let base = self.base();
        let deadline = Instant::now() + START_TIMEOUT;
        loop {
            {
                let inner = self.lock();
                // Stopped meanwhile, or exited (the watcher reports the crash).
                if inner.generation != generation || inner.child.is_none() {
                    return Err("the server stopped while starting".into());
                }
            }
            if let Ok(health) = self.health(&base).await {
                let needs_setup = self.needs_setup(&base).await.unwrap_or(false);
                let addresses = if settings.share {
                    lan_address(settings.port).into_iter().collect()
                } else {
                    Vec::new()
                };
                self.update(app, |s| {
                    s.phase = Phase::Running;
                    s.version = Some(health);
                    s.needs_setup = needs_setup;
                    s.addresses = addresses;
                });
                return Ok(());
            }
            if Instant::now() > deadline {
                let _ = self.stop(app).await;
                let message = "The server didn't start: see its log.".to_string();
                self.update(app, |s| s.error = Some(message.clone()));
                return Err(message);
            }
            tokio::time::sleep(Duration::from_millis(300)).await;
        }
    }

    /// Stops the server gracefully (killed if it doesn't stop in time).
    pub async fn stop(&self, app: &AppHandle) -> Result<(), String> {
        let secret = {
            let mut inner = self.lock();
            inner.wanted = false;
            inner.generation += 1;
            inner.snapshot.restart_in = None;
            if inner.child.is_none() {
                inner.snapshot.phase = Phase::Stopped;
                None
            } else {
                inner.snapshot.phase = Phase::Stopping;
                Some(inner.secret.clone())
            }
        };
        publish(app, &self.snapshot());
        let Some(secret) = secret else {
            return Ok(());
        };
        let _ = self
            .client
            .post(format!("{}/manager/shutdown", self.base()))
            .bearer_auth(secret)
            .send()
            .await;
        let deadline = Instant::now() + STOP_TIMEOUT;
        loop {
            {
                let mut inner = self.lock();
                let Some(child) = inner.child.as_mut() else {
                    break;
                };
                if child.try_wait().ok().flatten().is_some() {
                    inner.child = None;
                    break;
                }
                if Instant::now() > deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    inner.child = None;
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(200)).await;
        }
        self.update(app, |s| {
            s.phase = Phase::Stopped;
            s.addresses.clear();
        });
        Ok(())
    }

    /// What the server is busy with; None when it doesn't answer (stopped or starting).
    pub async fn busy(&self) -> Option<Busy> {
        let secret = self.lock().secret.clone();
        self.client
            .get(format!("{}/manager/state", self.base()))
            .bearer_auth(secret)
            .send()
            .await
            .ok()?
            .error_for_status()
            .ok()?
            .json()
            .await
            .ok()
    }

    /// Sends a request of the window to the server with the launch secret: only for backups, restore
    /// and the background jobs (`reachable`), so the secret opens nothing else. Errors carry the
    /// HTTP status (0 when the server didn't answer) and the server's message.
    pub async fn server_api(
        &self,
        method: &str,
        path: &str,
        body: Option<serde_json::Value>,
    ) -> Result<serde_json::Value, ApiFailure> {
        if !reachable(path) {
            return Err(ApiFailure::new(0, "Not a request of this app."));
        }
        let method = reqwest::Method::from_bytes(method.as_bytes())
            .map_err(|_| ApiFailure::new(0, "Not a method."))?;
        let secret = self.lock().secret.clone();
        // Backups and verifying take as long as the data does.
        let mut request = self
            .client
            .request(method, format!("{}{path}", self.base()))
            .bearer_auth(secret)
            .timeout(Duration::from_secs(6 * 3600));
        if let Some(body) = body {
            request = request.json(&body);
        }
        let response = request
            .send()
            .await
            .map_err(|_| ApiFailure::new(0, "The server isn't answering. Start it first."))?;
        let status = response.status();
        let text = response.text().await.unwrap_or_default();
        if status.is_success() {
            return Ok(serde_json::from_str(&text).unwrap_or(serde_json::Value::Null));
        }
        let message = serde_json::from_str::<serde_json::Value>(&text)
            .ok()
            .and_then(|problem| problem["detail"].as_str().map(str::to_owned))
            .unwrap_or_else(|| format!("The server answered {status}."));
        Err(ApiFailure::new(status.as_u16(), message))
    }

    /// The server's public key: its pages' address in the web UI.
    pub async fn key(&self) -> Option<String> {
        #[derive(Deserialize)]
        struct Health {
            public_key: String,
        }
        let health: Health = self
            .client
            .get(format!("{}/health", self.base()))
            .send()
            .await
            .ok()?
            .json()
            .await
            .ok()?;
        Some(health.public_key)
    }

    async fn health(&self, base: &str) -> Result<String, reqwest::Error> {
        #[derive(Deserialize)]
        struct Health {
            version: String,
        }
        let health: Health = self
            .client
            .get(format!("{base}/health"))
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        Ok(health.version)
    }

    async fn needs_setup(&self, base: &str) -> Result<bool, reqwest::Error> {
        #[derive(Deserialize)]
        struct Setup {
            needs_setup: bool,
        }
        let setup: Setup = self
            .client
            .get(format!("{base}/setup"))
            .send()
            .await?
            .json()
            .await?;
        Ok(setup.needs_setup)
    }

    /// Watches the process: an exit nobody asked for is a crash, restarted after `backoff`.
    /// While the server waits for its owner, checks every few seconds whether setup is done.
    pub fn watch(app: AppHandle) {
        tauri::async_runtime::spawn(async move {
            let mut tick = 0u32;
            loop {
                tokio::time::sleep(Duration::from_millis(500)).await;
                tick = tick.wrapping_add(1);
                let server = app.state::<Server>();
                let mut restart = None;
                let crashed = {
                    let mut inner = server.lock();
                    let exited = inner
                        .child
                        .as_mut()
                        .and_then(|c| c.try_wait().ok().flatten());
                    match exited {
                        Some(status) if inner.wanted && asked_restart(status.code()) => {
                            inner.child = None;
                            restart = Some(inner.generation);
                            None
                        }
                        Some(status) if inner.wanted => {
                            inner.child = None;
                            if inner.started_at.is_some_and(|t| t.elapsed() > STABLE) {
                                inner.failures = 0;
                            }
                            inner.failures += 1;
                            Some((status, inner.failures, inner.generation))
                        }
                        Some(_) => {
                            inner.child = None;
                            None
                        }
                        None => None,
                    }
                };
                if let Some(generation) = restart {
                    server.update(&app, |s| {
                        s.phase = Phase::Restarting;
                        s.error = None;
                        s.restart_in = None;
                    });
                    let current = server.lock().generation == generation;
                    if current {
                        let _ = server.start(&app).await;
                    }
                    continue;
                }
                if let Some((status, failures, generation)) = crashed {
                    eprintln!("server exited unexpectedly ({status})");
                    match backoff(failures) {
                        Some(wait) => {
                            server.update(&app, |s| {
                                s.phase = Phase::Crashed;
                                s.error = Some("The server stopped unexpectedly.".into());
                                s.restart_in = Some(wait.as_secs());
                                s.addresses.clear();
                            });
                            let app = app.clone();
                            tauri::async_runtime::spawn(async move {
                                tokio::time::sleep(wait).await;
                                let server = app.state::<Server>();
                                let current = {
                                    let inner = server.lock();
                                    inner.wanted && inner.generation == generation
                                };
                                if current {
                                    let _ = server.start(&app).await;
                                }
                            });
                        }
                        None => {
                            server.lock().wanted = false;
                            server.update(&app, |s| {
                                s.phase = Phase::Crashed;
                                s.error = Some(
                                    "The server keeps stopping: see the end of its log.".into(),
                                );
                                s.restart_in = None;
                                s.addresses.clear();
                            });
                        }
                    }
                    continue;
                }
                let snapshot = server.snapshot();
                if snapshot.phase == Phase::Running
                    && snapshot.needs_setup
                    && tick.is_multiple_of(6)
                {
                    let base = server.base();
                    if let Ok(false) = server.needs_setup(&base).await {
                        server.update(&app, |s| s.needs_setup = false);
                    }
                }
            }
        });
    }
}

fn publish(app: &AppHandle, snapshot: &Snapshot) {
    let _ = app.emit("server-state", snapshot);
    crate::tray::refresh(app);
}

fn spawn(app: &AppHandle, settings: &Settings, secret: &str) -> Result<Child, String> {
    let paths = app.path();
    let data = data_dir(app, settings)?;
    std::fs::create_dir_all(&data)
        .map_err(|e| format!("Can't create the data folder {}: {e}", data.display()))?;
    let logs = paths.app_log_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&logs).map_err(|e| e.to_string())?;
    // The previous run's log stays next to this one.
    let log_path = logs.join("server.log");
    let _ = std::fs::rename(&log_path, logs.join("server.1.log"));
    // shortcut: one log per run, never trimmed while it runs; rotate by size if long runs get big.
    let log = File::create(&log_path).map_err(|e| e.to_string())?;
    let mut command = Command::new(sidecar()?);
    command
        .args(settings.args(&data))
        // In the environment, not the arguments: other users' `ps` shows arguments.
        .env("LITHIUM_MANAGER_SECRET", secret)
        .stdout(log.try_clone().map_err(|e| e.to_string())?)
        .stderr(log);
    if let Some(ui) = paths
        .resource_dir()
        .ok()
        .map(|r| r.join("web"))
        .filter(|p| p.is_dir())
    {
        command.arg("--ui-dir").arg(ui);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // No console window for the server.
        command.creation_flags(0x0800_0000);
    }
    command
        .spawn()
        .map_err(|e| format!("Can't start the server: {e}"))
}

/// Runs `lithium-server name [new] --data-dir <dir>`: the server's name, after renaming it.
/// Works whether the server runs or not; a folder without a server gets one.
pub async fn name(dir: &Path, new: Option<&str>) -> Result<String, String> {
    let mut command = Command::new(sidecar()?);
    command.arg("name");
    if let Some(new) = new {
        command.arg(new);
    }
    command.arg("--data-dir").arg(dir);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let out = tauri::async_runtime::spawn_blocking(move || command.output())
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("Can't run the server: {e}"))?;
    let text = |bytes: &[u8]| String::from_utf8_lossy(bytes).trim().to_owned();
    if out.status.success() {
        Ok(text(&out.stdout))
    } else {
        let err = text(&out.stderr);
        Err(err
            .strip_prefix("lithium-server: ")
            .unwrap_or(&err)
            .to_owned())
    }
}

/// The data folder the server uses: the chosen one, or the standalone server's default.
pub fn data_dir(app: &AppHandle, settings: &Settings) -> Result<PathBuf, String> {
    match &settings.data_dir {
        Some(dir) => Ok(dir.clone()),
        None => Ok(default_data_dir(
            &app.path().data_dir().map_err(|e| e.to_string())?,
        )),
    }
}

/// The bundled server (next to the app's executable), or `LITHIUM_SERVER_BIN` while developing.
fn sidecar() -> Result<PathBuf, String> {
    if let Ok(path) = std::env::var("LITHIUM_SERVER_BIN") {
        return Ok(path.into());
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let name = if cfg!(windows) {
        "lithium-server.exe"
    } else {
        "lithium-server"
    };
    let path = exe.parent().ok_or("no app folder")?.join(name);
    if path.exists() {
        Ok(path)
    } else {
        Err(format!(
            "The server isn't bundled with this app ({}).",
            path.display()
        ))
    }
}

fn new_secret() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// Whether another program has the port. A bind alone isn't enough: with SO_REUSEADDR (Rust's
/// default on Unix) 127.0.0.1 binds while another server holds 0.0.0.0, so anything that
/// answers on this computer counts too.
pub fn port_taken(share: bool, port: u16) -> bool {
    let host = if share { "0.0.0.0" } else { "127.0.0.1" };
    TcpListener::bind((host, port)).is_err()
        || std::net::TcpStream::connect_timeout(
            &std::net::SocketAddr::from(([127, 0, 0, 1], port)),
            Duration::from_millis(300),
        )
        .is_ok()
}

pub fn free_port() -> Option<u16> {
    let listener = TcpListener::bind(("0.0.0.0", 0)).ok()?;
    Some(listener.local_addr().ok()?.port())
}

/// This computer's address on the home network: the one its default route goes out from.
/// Connecting a UDP socket sends nothing.
/// shortcut: one address; a computer on several networks shows the default route's only.
fn lan_address(port: u16) -> Option<String> {
    let socket = UdpSocket::bind(("0.0.0.0", 0)).ok()?;
    socket.connect(("192.0.2.1", 9)).ok()?;
    let ip = socket.local_addr().ok()?.ip();
    (!ip.is_loopback() && !ip.is_unspecified()).then(|| format!("http://{ip}:{port}"))
}

/// The last `lines` lines of a log file (it reads at most its last 1 MB).
pub fn tail(path: &Path, lines: usize) -> String {
    const WINDOW: u64 = 1 << 20;
    let Ok(mut file) = File::open(path) else {
        return String::new();
    };
    let len = file.metadata().map(|m| m.len()).unwrap_or(0);
    let start = len.saturating_sub(WINDOW);
    if file.seek(SeekFrom::Start(start)).is_err() {
        return String::new();
    }
    let mut bytes = Vec::new();
    let _ = file.read_to_end(&mut bytes);
    let text = String::from_utf8_lossy(&bytes);
    let all: Vec<&str> = text.lines().collect();
    // Started mid-file: the first line is cut.
    let from_line = usize::from(start > 0);
    let all = &all[from_line.min(all.len())..];
    all[all.len().saturating_sub(lines)..].join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restarts_wait_longer_then_stop() {
        assert_eq!(backoff(1), Some(Duration::from_secs(2)));
        assert_eq!(backoff(2), Some(Duration::from_secs(10)));
        assert_eq!(backoff(3), Some(Duration::from_secs(60)));
        assert_eq!(backoff(4), None);
        // A restart asked for isn't a crash; other codes and signals are.
        assert!(asked_restart(Some(75)));
        assert!(!asked_restart(Some(1)));
        assert!(!asked_restart(None));
    }

    #[test]
    fn the_window_reaches_only_backups_and_jobs() {
        for path in [
            "/server/backups",
            "/server/restore/inspect",
            "/manager/activity/sonic/pause",
            "/manager/jobs",
        ] {
            assert!(reachable(path), "{path}");
        }
        for path in [
            "/users",
            "/manager/shutdown",
            "/server/backupsx",
            "/server/backups/../users",
            "/manager/jobs/../shutdown",
        ] {
            assert!(!reachable(path), "{path}");
        }
    }

    #[test]
    fn tail_keeps_the_last_lines() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("server.log");
        std::fs::write(&path, "a\nb\nc\nd\n").unwrap();
        assert_eq!(tail(&path, 2), "c\nd");
        assert_eq!(tail(&path, 10), "a\nb\nc\nd");
        assert_eq!(tail(&dir.path().join("missing"), 2), "");
    }

    #[test]
    fn a_port_something_answers_on_is_taken() {
        let listener = TcpListener::bind(("0.0.0.0", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        assert!(port_taken(false, port));
        assert!(port_taken(true, port));
        drop(listener);
        assert!(!port_taken(false, port));
    }

    #[test]
    fn secrets_are_long_and_new() {
        let a = new_secret().unwrap();
        assert_eq!(a.len(), 64);
        assert_ne!(a, new_secret().unwrap());
    }
}
