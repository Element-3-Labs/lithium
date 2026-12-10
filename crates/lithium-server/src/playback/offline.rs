//! Copies of files kept offline on devices whose player can't play the original (an MKV in a web
//! view, HEVC in Chrome): one MP4 made once, shared by every device asking for the same copy, and
//! removed after a week unused.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::sync::Semaphore;
use tracing::{info, warn};

use super::decide::Decision;

/// Copies unused this long are removed.
const UNUSED: Duration = Duration::from_secs(7 * 24 * 60 * 60);

/// Where a copy stands.
#[derive(Debug, Clone, PartialEq)]
pub enum Copy {
    /// Waiting for another copy to finish, or being made: how far (0–1).
    Preparing(f64),
    /// Ready: its path and size.
    Ready(PathBuf, i64),
    /// FFmpeg failed: why.
    Failed(String),
}

/// The copies being made, and where finished ones are kept.
pub struct Copies {
    dir: PathBuf,
    /// Copies being made (or failed), by key; finished ones are just files in `dir`.
    jobs: Mutex<HashMap<String, Copy>>,
    /// One conversion at a time: they're long, and playback comes first.
    slots: Arc<Semaphore>,
    /// Where each copy shows on the Jobs page (none in tests).
    registry: Option<Arc<crate::jobs::Jobs>>,
}

/// What a copy is, for the Jobs page: its title and who it's for.
pub struct Label {
    pub title: String,
    pub by: String,
}

impl Copies {
    pub fn new(dir: PathBuf, registry: Option<Arc<crate::jobs::Jobs>>) -> Arc<Self> {
        Arc::new(Self {
            dir,
            jobs: Mutex::default(),
            slots: Arc::new(Semaphore::new(1)),
            registry,
        })
    }

    fn path(&self, key: &str) -> PathBuf {
        self.dir.join(format!("{key}.mp4"))
    }

    /// The copy `key` (unique per file version and plan): ready, or started now and preparing.
    /// `args` writes it to the given path; `duration` (seconds) turns FFmpeg's time into progress.
    pub fn get_or_start(
        self: &Arc<Self>,
        key: &str,
        ffmpeg: &Path,
        args: impl FnOnce(&Path) -> Vec<String>,
        duration: Option<f64>,
        label: Label,
    ) -> Copy {
        let done = self.path(key);
        if let Ok(meta) = std::fs::metadata(&done) {
            // Used again: it stays a week more.
            let _ = std::fs::File::options()
                .append(true)
                .open(&done)
                .and_then(|f| f.set_modified(SystemTime::now()));
            return Copy::Ready(done, meta.len() as i64);
        }
        let mut jobs = self.jobs.lock().expect("copies lock");
        if let Some(job) = jobs.get(key) {
            return job.clone();
        }
        jobs.insert(key.to_owned(), Copy::Preparing(0.0));
        drop(jobs);
        let part = self.dir.join(format!("{key}.part.mp4"));
        let args = args(&part);
        let (this, key, ffmpeg) = (Arc::clone(self), key.to_owned(), ffmpeg.to_path_buf());
        let job = format!("offline:{key}");
        let name = format!("Preparing {} for offline", label.title);
        if let Some(registry) = &self.registry {
            registry.asked_by(&job, &label.by);
            registry.wait(&job, &name, "another offline copy", 1, &[]);
        }
        tokio::spawn(async move {
            let outcome = this.make(&key, &ffmpeg, args, duration, &name).await;
            if let Some(registry) = &this.registry {
                registry.finish(&job, if outcome.is_ok() { "done" } else { "failed" });
            }
            let mut jobs = this.jobs.lock().expect("copies lock");
            match outcome {
                Ok(()) => {
                    info!(key, "offline copy ready");
                    jobs.remove(&key);
                }
                Err(e) => {
                    warn!(key, error = %e, "offline copy failed");
                    let _ = std::fs::remove_file(&part);
                    jobs.insert(key, Copy::Failed(e));
                }
            }
        });
        Copy::Preparing(0.0)
    }

    async fn make(
        &self,
        key: &str,
        ffmpeg: &Path,
        args: Vec<String>,
        duration: Option<f64>,
        name: &str,
    ) -> Result<(), String> {
        let job = &format!("offline:{key}");
        let (part, done) = (&self.dir.join(format!("{key}.part.mp4")), &self.path(key));
        let _slot = Arc::clone(&self.slots)
            .acquire_owned()
            .await
            .map_err(|e| e.to_string())?;
        if let Some(registry) = &self.registry {
            registry.start(job, name, 1, &[]);
        }
        tokio::fs::create_dir_all(&self.dir)
            .await
            .map_err(|e| e.to_string())?;
        info!(key, "offline copy started");
        let mut child = tokio::process::Command::new(ffmpeg)
            .args(&args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| format!("FFmpeg isn't available on the server: {e}"))?;
        let stdout = child.stdout.take().expect("piped stdout");
        let mut lines = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            if let (Some(total), Some(us)) = (
                duration,
                line.strip_prefix("out_time_us=")
                    .and_then(|v| v.trim().parse::<f64>().ok()),
            ) {
                let progress = (us / 1_000_000.0 / total).clamp(0.0, 0.99);
                if let Some(registry) = &self.registry {
                    registry.step(job, Some(format!("{:.0}% converted", progress * 100.0)), 1);
                }
                self.jobs
                    .lock()
                    .expect("copies lock")
                    .insert(key.to_owned(), Copy::Preparing(progress));
            }
        }
        let output = child.wait_with_output().await.map_err(|e| e.to_string())?;
        if !output.status.success() {
            let message = String::from_utf8_lossy(&output.stderr);
            return Err(message
                .lines()
                .last()
                .unwrap_or("the conversion failed")
                .trim()
                .to_owned());
        }
        tokio::fs::rename(part, done)
            .await
            .map_err(|e| e.to_string())
    }

    /// Removes copies unused for a week, and leftovers of copies cut short.
    pub fn reap(&self) {
        let Ok(entries) = std::fs::read_dir(&self.dir) else {
            return;
        };
        let jobs = self.jobs.lock().expect("copies lock");
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let busy = name
                .strip_suffix(".part.mp4")
                .is_some_and(|key| jobs.contains_key(key));
            let old = entry
                .metadata()
                .and_then(|m| m.modified())
                .is_ok_and(|t| t.elapsed().unwrap_or_default() > UNUSED);
            if !busy && (old || name.ends_with(".part.mp4")) {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
}

/// The key of a copy: the file's version and what the copy does to it.
pub fn key(file_id: i64, modified: i64, decision: &Decision, quality: &str) -> String {
    let plan = format!("{:?}{:?}{quality}", decision.video, decision.audio);
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in plan.bytes() {
        hash = (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3);
    }
    format!("{file_id}-{modified}-{hash:016x}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::playback::decide::{AudioPlan, Method, VideoPlan};

    fn decision(video: VideoPlan) -> Decision {
        Decision {
            method: Method::Remux,
            video: Some((0, video)),
            audio: Some((1, AudioPlan::Copy)),
            burn_subtitle: None,
            burn_text: None,
            progressive: false,
            equalizer: None,
            reasons: vec![],
        }
    }

    #[test]
    fn a_copy_is_keyed_by_file_version_and_plan() {
        let copy = decision(VideoPlan::Copy { hevc: false });
        assert_eq!(key(1, 10, &copy, "original"), key(1, 10, &copy, "original"));
        assert_ne!(
            key(1, 10, &copy, "original"),
            key(1, 11, &copy, "original"),
            "a changed file"
        );
        assert_ne!(
            key(1, 10, &copy, "original"),
            key(1, 10, &copy, "720p"),
            "another quality"
        );
        assert_ne!(
            key(1, 10, &copy, "original"),
            key(1, 10, &decision(VideoPlan::Copy { hevc: true }), "original")
        );
    }

    #[test]
    fn reaping_keeps_recent_copies_and_running_jobs() {
        let dir = tempfile::tempdir().unwrap();
        let copies = Copies::new(dir.path().to_path_buf(), None);
        std::fs::write(dir.path().join("a.mp4"), b"x").unwrap();
        std::fs::write(dir.path().join("b.part.mp4"), b"x").unwrap();
        std::fs::write(dir.path().join("c.part.mp4"), b"x").unwrap();
        copies
            .jobs
            .lock()
            .unwrap()
            .insert("c".into(), Copy::Preparing(0.5));
        let old = std::fs::File::options()
            .append(true)
            .open(dir.path().join("a.mp4"))
            .unwrap();
        old.set_modified(SystemTime::now() - UNUSED - Duration::from_secs(60))
            .unwrap();
        copies.reap();
        let mut left: Vec<String> = std::fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        left.sort();
        assert_eq!(left, ["c.part.mp4"]);
    }
}
