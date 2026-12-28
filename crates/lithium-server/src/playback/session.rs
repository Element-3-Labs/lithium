//! Playback sessions: one FFmpeg process per (user, file, start position), writing HLS into a folder.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Child;
use tokio::sync::OnceCell;
use tracing::{info, warn};
use utoipa::ToSchema;

use super::command;
use super::decide::{Decision, Method};
use super::encoders::{self, Encoders};
use crate::config::HardwareAcceleration;

pub struct Session {
    pub id: String,
    pub user_id: i64,
    /// The device session that started it (0 for none).
    pub device: i64,
    pub file_id: i64,
    /// Position in the file where this session's timeline starts (seconds).
    pub start: f64,
    pub method: Method,
    /// The source file.
    pub input: PathBuf,
    /// HLS output folder (remux and transcode).
    pub dir: Option<PathBuf>,
    /// Progressive output: FFmpeg's arguments, run when the device opens the stream, and its format.
    ts_args: Option<(Vec<String>, command::Format)>,
    child: Mutex<Option<Child>>,
    last_access: Mutex<Instant>,
    /// Last error line FFmpeg printed, if it failed.
    pub failure: Arc<Mutex<Option<String>>>,
    /// The file stopped being readable on the way (its share or disk went): what's converted isn't
    /// all of it, though FFmpeg exits well and ends the playlist there.
    pub cut: Arc<std::sync::atomic::AtomicBool>,
    /// A converted song's length from its start (s): its playlist is given whole from the first segment.
    pub song_length: std::sync::OnceLock<f64>,
    /// The library file, when `input` is its optimized version: subtitles are read from it.
    pub original: std::sync::OnceLock<PathBuf>,
    /// Who listens on the linked server that opened it (`PlaybackRequest::listener`).
    pub listener: std::sync::OnceLock<String>,
    /// Its conversion is finished and `KEPT` written: the next run takes the session up again.
    kept: std::sync::atomic::AtomicBool,
}

/// A finished session, described in its folder: a restarted server serves it again, so the
/// players reading it notice nothing. (A hidden file: the session's address never serves those.)
const KEPT: &str = ".session.json";

#[derive(Serialize, Deserialize)]
struct Kept {
    user_id: i64,
    device: i64,
    file_id: i64,
    start: f64,
    method: Method,
    input: PathBuf,
    original: Option<PathBuf>,
    song_length: Option<f64>,
    listener: Option<String>,
}

fn once<T>(value: Option<T>) -> std::sync::OnceLock<T> {
    value.map_or_else(std::sync::OnceLock::new, std::sync::OnceLock::from)
}

/// How many times the idle timeout a session with no FFmpeg running is kept.
pub const IDLE_DONE_FACTOR: u32 = 10;

impl Session {
    /// The library file the session plays (its subtitles live there).
    pub fn source(&self) -> &Path {
        self.original.get().unwrap_or(&self.input)
    }

    pub fn touch(&self) {
        *self.last_access.lock().expect("session lock") = Instant::now();
    }

    /// `Some(message)` once FFmpeg has exited with an error.
    pub fn failed(&self) -> Option<String> {
        let mut child = self.child.lock().expect("session lock");
        let exited = child.as_mut().and_then(|c| c.try_wait().ok().flatten());
        match exited {
            Some(status) if !status.success() => Some(
                self.failure
                    .lock()
                    .expect("failure lock")
                    .clone()
                    .unwrap_or_else(|| format!("conversion stopped ({status})")),
            ),
            _ => None,
        }
    }

    /// A progressive session's stream format (`stream.ts`, or `stream.flac`/`.mp3` for music).
    pub fn stream_format(&self) -> Option<command::Format> {
        self.ts_args.as_ref().map(|(_, format)| *format)
    }

    /// Starts (or restarts, for a device that reconnects) the progressive stream; FFmpeg's output.
    pub fn open_stream(&self, ffmpeg: &Path) -> Result<tokio::process::ChildStdout, StartError> {
        let (args, _) = self
            .ts_args
            .as_ref()
            .ok_or(StartError::Spawn("not a progressive session".into()))?;
        let mut slot = self.child.lock().expect("session lock");
        if let Some(mut previous) = slot.take() {
            let _ = previous.start_kill();
        }
        let mut child = tokio::process::Command::new(ffmpeg)
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| StartError::Spawn(e.to_string()))?;
        log_failures(&mut child, &self.id, &self.failure, &self.cut);
        let stdout = child
            .stdout
            .take()
            .ok_or(StartError::Spawn("no output".into()))?;
        *slot = Some(child);
        Ok(stdout)
    }

    pub(crate) fn running(&self) -> bool {
        let mut child = self.child.lock().expect("session lock");
        child
            .as_mut()
            .is_some_and(|c| matches!(c.try_wait(), Ok(None)))
    }

    /// Writes `KEPT` once FFmpeg has finished well (never for a conversion cut short: its playlist
    /// would end the film early). Whether the session is kept.
    fn keep(&self) -> bool {
        use std::sync::atomic::Ordering;
        if self.kept.load(Ordering::Relaxed) {
            return true;
        }
        let Some(dir) = &self.dir else { return false };
        let finished = {
            let mut child = self.child.lock().expect("session lock");
            child
                .as_mut()
                .is_some_and(|c| matches!(c.try_wait(), Ok(Some(status)) if status.success()))
        };
        if !finished || self.cut.load(Ordering::Relaxed) {
            return false;
        }
        let kept = Kept {
            user_id: self.user_id,
            device: self.device,
            file_id: self.file_id,
            start: self.start,
            method: self.method,
            input: self.input.clone(),
            original: self.original.get().cloned(),
            song_length: self.song_length.get().copied(),
            listener: self.listener.get().cloned(),
        };
        // Whole or not at all: a half-written one is left out by `restore`.
        let written = serde_json::to_vec(&kept)
            .map_err(std::io::Error::from)
            .and_then(|json| std::fs::write(dir.join(KEPT), json));
        if let Err(e) = written {
            warn!(session = self.id, error = %e, "a finished stream couldn't be kept for a restart");
            return false;
        }
        self.kept.store(true, Ordering::Relaxed);
        true
    }

    /// The finished session a previous run left in `dir`.
    fn restore(dir: &Path) -> Option<Self> {
        let id = dir.file_name()?.to_str()?.to_owned();
        let kept: Kept = serde_json::from_slice(&std::fs::read(dir.join(KEPT)).ok()?).ok()?;
        Some(Self {
            id,
            user_id: kept.user_id,
            device: kept.device,
            file_id: kept.file_id,
            start: kept.start,
            method: kept.method,
            input: kept.input,
            dir: Some(dir.to_path_buf()),
            ts_args: None,
            child: Mutex::new(None),
            last_access: Mutex::new(Instant::now()),
            failure: Arc::default(),
            cut: Arc::default(),
            song_length: once(kept.song_length),
            original: once(kept.original),
            listener: once(kept.listener),
            kept: true.into(),
        })
    }

    fn stop(&self) {
        if let Some(mut child) = self.child.lock().expect("session lock").take() {
            let _ = child.start_kill();
        }
        if let Some(dir) = &self.dir {
            let dir = dir.clone();
            tokio::spawn(async move {
                // Give FFmpeg a moment to release its files.
                tokio::time::sleep(Duration::from_millis(300)).await;
                let _ = tokio::fs::remove_dir_all(dir).await;
            });
        }
    }
}

/// Whether this line of FFmpeg's says its input stopped being readable (not that it's damaged).
fn input_lost(line: &str) -> bool {
    line.contains("Error during demuxing: ")
        && ["Input/output error", "Connection", "timed out"]
            .iter()
            .any(|why| line.contains(why))
}

/// Logs FFmpeg's error lines, keeps the last one for the client, and notes an input lost (`cut`).
fn log_failures(
    child: &mut Child,
    id: &str,
    failure: &Arc<Mutex<Option<String>>>,
    cut: &Arc<std::sync::atomic::AtomicBool>,
) {
    if let Some(stderr) = child.stderr.take() {
        let failure = Arc::clone(failure);
        let cut = Arc::clone(cut);
        let session_id = id.to_owned();
        tokio::spawn(async move {
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                warn!(session = session_id, "ffmpeg: {line}");
                if input_lost(&line) {
                    cut.store(true, std::sync::atomic::Ordering::Relaxed);
                }
                *failure.lock().expect("failure lock") = Some(line);
            }
        });
    }
}

#[derive(Debug, thiserror::Error)]
pub enum StartError {
    #[error("The server is already converting {0} videos. Try again when one finishes.")]
    Busy(usize),
    #[error("cannot start ffmpeg: {0}")]
    Spawn(String),
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

#[derive(Debug, Serialize, ToSchema)]
pub struct SessionInfo {
    pub id: String,
    pub user_id: i64,
    /// The device session that started it, for naming the device.
    #[serde(skip)]
    pub device: i64,
    pub file_id: i64,
    pub method: Method,
    pub start: f64,
    pub idle_seconds: u64,
}

pub struct Transcoder {
    pub ffmpeg: PathBuf,
    root: PathBuf,
    mode: HardwareAcceleration,
    encoders: OnceCell<Encoders>,
    max: usize,
    idle: Duration,
    sessions: Mutex<HashMap<String, Arc<Session>>>,
}

impl Transcoder {
    /// Sessions write under `root`. Finished streams of a previous run are taken up again (unused,
    /// they go like any idle session); its other leftovers are deleted.
    pub fn new(
        ffmpeg: PathBuf,
        root: PathBuf,
        mode: HardwareAcceleration,
        max: usize,
        idle: Duration,
    ) -> Arc<Self> {
        let mut sessions = HashMap::new();
        for entry in std::fs::read_dir(&root).into_iter().flatten().flatten() {
            match Session::restore(&entry.path()) {
                Some(session) => {
                    sessions.insert(session.id.clone(), Arc::new(session));
                }
                None => {
                    let _ = std::fs::remove_dir_all(entry.path());
                }
            }
        }
        Arc::new(Self {
            ffmpeg,
            root,
            mode,
            encoders: OnceCell::new(),
            max,
            idle,
            sessions: Mutex::new(sessions),
        })
    }

    /// Encoders found on this machine (detected once, on first use).
    pub async fn encoders(&self) -> &Encoders {
        self.encoders
            .get_or_init(|| async {
                let found = encoders::detect(&self.ffmpeg, self.mode).await;
                info!(h264 = found.h264, hevc = ?found.hevc, tonemap = ?found.tonemap, "video encoders");
                if found.tonemap.is_none() {
                    warn!(
                        "this FFmpeg can't tone-map HDR to SDR (no zscale, and its scale filter is older than FFmpeg 8): HDR plays with washed-out colours on SDR screens"
                    );
                }
                found
            })
            .await
    }

    /// Starts a session. It never stops another: the player closes the one it replaces
    /// (`DELETE`), and unused sessions stop when idle. Two quick starts of one file (a double
    /// mount, quick seeks) can finish in any order, and only the player knows which it keeps.
    pub async fn start(
        &self,
        // The person, and the device session asking.
        (user_id, device): (i64, i64),
        file_id: i64,
        input: &Path,
        // What FFmpeg reads: `input`, or a loopback address for a file on a network share.
        tool_input: &str,
        decision: &Decision,
        start: f64,
    ) -> Result<Arc<Session>, StartError> {
        let id = uuid::Uuid::new_v4().simple().to_string();
        let mut session = Session {
            id: id.clone(),
            user_id,
            device,
            file_id,
            start,
            method: decision.method,
            input: input.to_path_buf(),
            dir: None,
            ts_args: None,
            child: Mutex::new(None),
            last_access: Mutex::new(Instant::now()),
            failure: Arc::default(),
            cut: Arc::default(),
            song_length: std::sync::OnceLock::new(),
            original: std::sync::OnceLock::new(),
            listener: std::sync::OnceLock::new(),
            kept: false.into(),
        };

        if decision.method != Method::Direct {
            let running = self
                .sessions
                .lock()
                .expect("sessions lock")
                .values()
                .filter(|s| s.running())
                .count();
            if running >= self.max {
                return Err(StartError::Busy(running));
            }
            let encoders = self.encoders().await.clone();
            if decision.progressive {
                // FFmpeg runs when the device opens the stream (see `open_stream`).
                session.ts_args = Some((
                    command::ts_args(Path::new(tool_input), start, decision, &encoders),
                    command::progressive_format(decision),
                ));
                info!(session = id, method = ?decision.method, start, "progressive playback session ready");
                let session = Arc::new(session);
                self.sessions
                    .lock()
                    .expect("sessions lock")
                    .insert(id, Arc::clone(&session));
                return Ok(session);
            }
            let dir = self.root.join(&id);
            tokio::fs::create_dir_all(&dir).await?;
            let args = command::hls_args(Path::new(tool_input), start, decision, &encoders, &dir);
            let mut child = tokio::process::Command::new(&self.ffmpeg)
                .args(&args)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::piped())
                .kill_on_drop(true)
                .spawn()
                .map_err(|e| StartError::Spawn(e.to_string()))?;
            log_failures(&mut child, &id, &session.failure, &session.cut);
            info!(session = id, method = ?decision.method, start, "playback session started");
            session.child = Mutex::new(Some(child));
            session.dir = Some(dir);
        }

        let session = Arc::new(session);
        self.sessions
            .lock()
            .expect("sessions lock")
            .insert(id, Arc::clone(&session));
        Ok(session)
    }

    /// A live session, marked as used.
    pub fn get(&self, id: &str) -> Option<Arc<Session>> {
        let session = self
            .sessions
            .lock()
            .expect("sessions lock")
            .get(id)
            .cloned()?;
        session.touch();
        Some(session)
    }

    pub fn stop(&self, id: &str) -> bool {
        let session = self.sessions.lock().expect("sessions lock").remove(id);
        session.map(|s| s.stop()).is_some()
    }

    /// Stops sessions idle for longer than the idle timeout. One whose FFmpeg isn't running (a
    /// finished conversion, a file played as it is) costs nothing but its files: it stays ten times
    /// longer, so a player paused or out of reach a while (a tunnel) finds it again.
    pub fn reap(&self) {
        // Finished ones are described on disk as soon as they are: a crash keeps them too.
        let all: Vec<Arc<Session>> = {
            let sessions = self.sessions.lock().expect("sessions lock");
            sessions.values().cloned().collect()
        };
        for session in all {
            session.keep();
        }
        let expired: Vec<Arc<Session>> = {
            let mut sessions = self.sessions.lock().expect("sessions lock");
            let ids: Vec<String> = sessions
                .values()
                .filter(|s| {
                    let idle = if s.running() {
                        self.idle
                    } else {
                        self.idle * IDLE_DONE_FACTOR
                    };
                    s.last_access.lock().expect("session lock").elapsed() > idle
                })
                .map(|s| s.id.clone())
                .collect();
            ids.iter().filter_map(|id| sessions.remove(id)).collect()
        };
        for session in expired {
            info!(session = session.id, "playback session idle; stopped");
            session.stop();
        }
    }

    /// Checks for idle sessions every few seconds.
    pub fn spawn_reaper(self: &Arc<Self>) {
        let kept = self.sessions.lock().expect("sessions lock").len();
        if kept > 0 {
            info!(
                sessions = kept,
                "finished streams kept from before the restart"
            );
        }
        let this = Arc::clone(self);
        tokio::spawn(async move {
            let mut tick = tokio::time::interval((this.idle / 4).max(Duration::from_millis(250)));
            loop {
                tick.tick().await;
                this.reap();
            }
        });
    }

    /// The server stops: conversions under way end, finished streams stay for the next run.
    pub fn shutdown(&self) {
        let sessions: Vec<Arc<Session>> = self
            .sessions
            .lock()
            .expect("sessions lock")
            .drain()
            .map(|(_, s)| s)
            .collect();
        for session in sessions {
            if !session.keep() {
                session.stop();
            }
        }
    }

    /// How many play at once for account `user_id`, besides `listener`: a listener's sessions (a
    /// song and those loaded around it) are one.
    pub fn playing(&self, user_id: i64, listener: Option<&str>) -> usize {
        let sessions = self.sessions.lock().expect("sessions lock");
        let mut seen = std::collections::HashSet::new();
        sessions
            .values()
            .filter(|s| s.user_id == user_id)
            .filter(|s| match s.listener.get() {
                Some(one) => Some(one.as_str()) != listener && seen.insert(one.as_str()),
                None => true,
            })
            .count()
    }

    pub fn active(&self) -> Vec<SessionInfo> {
        self.sessions
            .lock()
            .expect("sessions lock")
            .values()
            .map(|s| SessionInfo {
                id: s.id.chars().take(8).collect(),
                user_id: s.user_id,
                device: s.device,
                file_id: s.file_id,
                method: s.method,
                start: s.start,
                idle_seconds: s
                    .last_access
                    .lock()
                    .expect("session lock")
                    .elapsed()
                    .as_secs(),
            })
            .collect()
    }
}
