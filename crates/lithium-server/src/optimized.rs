//! Optimized versions: copies of movies and episodes converted ahead of time for phones (720p) or
//! TVs (1080p), H.264 and AAC, so playing them on a weak device or a slow link needs no live
//! conversion. A background job makes them one at a time, paused while something plays; playback
//! takes one when the library file would be converted (see [`for_playback`]).

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncBufReadExt, BufReader};
use tracing::{info, warn};
use utoipa::ToSchema;

use crate::AppState;
use crate::analysis::{busy, show_waiting};
use crate::auth::NOW;
use crate::media::MediaInfo;
use crate::playback::decide::{self, Capabilities, Decision, Method, PlaybackRequest};

pub(crate) const JOB: &str = "optimize";
const NAME: &str = "Making optimized versions";
const PAUSE: &[crate::jobs::Control] = &[crate::jobs::Control::Pause];
/// How often libraries kept optimized are checked for new files, without a wake.
const CHECK_EVERY: Duration = Duration::from_secs(10 * 60);
/// How often a running conversion checks whether something started playing.
const WATCH_EVERY: Duration = Duration::from_secs(5);

/// What a version is made for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(rename_all = "lowercase")]
pub enum Target {
    /// 720p, 4 Mb/s, stereo.
    Phone,
    /// 1080p, 8 Mb/s, up to 5.1.
    Tv,
}

impl Target {
    pub fn label(self) -> &'static str {
        match self {
            Target::Phone => "phones",
            Target::Tv => "TVs",
        }
    }

    /// What the copy is made for: plain H.264 and AAC in MP4, which every app plays as it is.
    fn request(self) -> PlaybackRequest {
        let (height, bitrate, channels) = match self {
            Target::Phone => (720, 4_000_000, 2),
            Target::Tv => (1080, 8_000_000, 6),
        };
        PlaybackRequest {
            capabilities: Capabilities {
                containers: vec!["mp4".into()],
                video_codecs: vec!["h264".into()],
                audio_codecs: vec!["aac".into()],
                // The copy is an MP4 file: the decision only plans its streams.
                hls: true,
                max_height: Some(height),
                max_audio_channels: Some(channels),
                ..Capabilities::default()
            },
            max_bitrate: Some(bitrate),
            ..PlaybackRequest::default()
        }
    }
}

/// The background job's state: woken when versions are asked for.
#[derive(Default)]
pub struct Worker {
    pub wake: tokio::sync::Notify,
    /// The version being made, and how far (0–1).
    progress: std::sync::Mutex<Option<(i64, f64)>>,
}

impl Worker {
    /// How far version `id` is, when it's the one being made.
    pub fn progress(&self, id: i64) -> Option<f64> {
        self.progress
            .lock()
            .expect("optimize lock")
            .filter(|(at, _)| *at == id)
            .map(|(_, p)| p)
    }
}

/// Where versions are kept.
pub fn dir(state: &AppState) -> PathBuf {
    state.data_dir.join("optimized")
}

pub fn path(state: &AppState, id: i64) -> PathBuf {
    dir(state).join(format!("{id}.mp4"))
}

/// Runs the job: at startup, when woken, and every few minutes for new files.
pub fn spawn(state: AppState) {
    tokio::spawn(async move {
        remove_orphans(&state).await;
        // A version cut short by a restart is made again.
        unmake(&state).await;
        loop {
            let Some(done) = state.jobs.while_on(JOB, pass(&state)).await else {
                // Cut short: what was being made is made again once it's on.
                unmake(&state).await;
                continue;
            };
            if let Err(e) = done {
                warn!(error = format!("{e:#}"), "optimized versions stopped");
            }
            let _ = tokio::time::timeout(CHECK_EVERY, state.optimized.wake.notified()).await;
        }
    });
}

/// Puts a version cut short while it was made back in the queue.
async fn unmake(state: &AppState) {
    *state.optimized.progress.lock().expect("optimize lock") = None;
    let cut: Vec<i64> = sqlx::query_scalar(
        "UPDATE optimized_versions SET status = 'waiting' WHERE status = 'making' RETURNING id",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    for id in cut {
        let _ = tokio::fs::remove_file(part(state, id)).await;
    }
}

/// Queues the files of libraries kept optimized and those changed since, then makes every version
/// waiting (public for the tests).
pub async fn pass(state: &AppState) -> Result<()> {
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT OR IGNORE INTO optimized_versions (file_id, target, created_at)
         SELECT f.id, l.optimize, {NOW} FROM media_files f
         JOIN libraries l ON l.id = f.library_id JOIN items i ON i.id = f.item_id
         WHERE l.optimize IS NOT NULL AND i.kind IN ('movie', 'episode')"
    )))
    .execute(&state.db)
    .await?;
    sqlx::query(
        "UPDATE optimized_versions SET status = 'waiting'
         WHERE status IN ('ready', 'not_needed', 'failed') AND source_modified IS NOT
               (SELECT modified_at FROM media_files f WHERE f.id = file_id)",
    )
    .execute(&state.db)
    .await?;
    loop {
        let left: i64 =
            sqlx::query_scalar("SELECT count(*) FROM optimized_versions WHERE status = 'waiting'")
                .fetch_one(&state.db)
                .await?;
        if left == 0 {
            state.jobs.finish(JOB, "done");
            return Ok(());
        }
        if busy(state) {
            show_waiting(state, JOB, NAME, PAUSE, left).await;
        } else {
            state.jobs.start(JOB, NAME, left, PAUSE);
        }
        state.jobs.hold(JOB).await;
        crate::analysis::wait_for_playback(state, JOB, NAME, PAUSE, left).await;
        let Some((id, file_id, target)): Option<(i64, i64, Target)> = sqlx::query_as(
            "SELECT id, file_id, target FROM optimized_versions WHERE status = 'waiting'
             ORDER BY id LIMIT 1",
        )
        .fetch_optional(&state.db)
        .await?
        else {
            continue;
        };
        sqlx::query("UPDATE optimized_versions SET status = 'making', error = NULL WHERE id = ?")
            .bind(id)
            .execute(&state.db)
            .await?;
        let outcome = make(state, id, file_id, target, left).await;
        *state.optimized.progress.lock().expect("optimize lock") = None;
        if let Err(e) = outcome {
            warn!(id, error = format!("{e:#}"), "optimized version failed");
            let _ = tokio::fs::remove_file(part(state, id)).await;
            sqlx::query("UPDATE optimized_versions SET status = 'failed', error = ? WHERE id = ?")
                .bind(format!("{e:#}"))
                .bind(id)
                .execute(&state.db)
                .await?;
        }
    }
}

fn part(state: &AppState, id: i64) -> PathBuf {
    dir(state).join(format!("{id}.part.mp4"))
}

/// Makes version `id` of file `file_id`, and records it.
async fn make(state: &AppState, id: i64, file_id: i64, target: Target, left: i64) -> Result<()> {
    let (path, modified, probe, title): (String, i64, Option<String>, String) = sqlx::query_as(
        "SELECT f.path, f.modified_at, f.probe, i.title FROM media_files f
         JOIN items i ON i.id = f.item_id WHERE f.id = ?",
    )
    .bind(file_id)
    .fetch_one(&state.db)
    .await?;
    let input = state.shares.input(&path);
    let info = match probe.as_deref().and_then(|p| serde_json::from_str(p).ok()) {
        Some(info) => info,
        None => crate::media::probe(&state.ffprobe, Path::new(&input)).await?,
    };
    let request = target.request();
    let decision = decide::decide(&info, &request).map_err(anyhow::Error::msg)?;
    if decision.method == Method::Direct {
        // Already plain H.264 and AAC within the size: the file itself plays everywhere.
        sqlx::query(
            "UPDATE optimized_versions SET status = 'not_needed', source_modified = ? WHERE id = ?",
        )
        .bind(modified)
        .bind(id)
        .execute(&state.db)
        .await?;
        return Ok(());
    }
    // Every audio track is kept, the decision's first (the default one).
    let mut audio: Vec<i64> = decision.audio.iter().map(|(index, _)| *index).collect();
    let extra: Vec<(i64, decide::AudioPlan)> = info
        .audio
        .iter()
        .filter(|a| !audio.contains(&a.index))
        .map(|a| (a.index, decide::offline_audio(a, &request.capabilities)))
        .collect();
    audio.extend(extra.iter().map(|(index, _)| *index));
    let encoders = state.transcoder.encoders().await.clone();
    tokio::fs::create_dir_all(dir(state)).await?;
    let part = part(state, id);
    let args =
        crate::playback::command::mp4_args(Path::new(&input), &decision, &extra, &encoders, &part);
    state
        .jobs
        .step(JOB, Some(format!("{title}, for {}", target.label())), left);
    info!(id, file_id, ?target, "optimized version started");
    convert(state, id, args, info.duration, &title, left).await?;
    let done = self::path(state, id);
    tokio::fs::rename(&part, &done).await?;
    let made = crate::media::probe(&state.ffprobe, &done)
        .await
        .context("reading the optimized version")?;
    let size = tokio::fs::metadata(&done).await?.len() as i64;
    sqlx::query(
        "UPDATE optimized_versions SET status = 'ready', source_modified = ?, size = ?, info = ?,
         audio = ? WHERE id = ?",
    )
    .bind(modified)
    .bind(size)
    .bind(serde_json::to_string(&made)?)
    .bind(serde_json::to_string(&audio)?)
    .bind(id)
    .execute(&state.db)
    .await?;
    info!(id, size, "optimized version ready");
    Ok(())
}

/// Runs FFmpeg, stopping it while something plays.
async fn convert(
    state: &AppState,
    id: i64,
    args: Vec<String>,
    duration: Option<f64>,
    title: &str,
    left: i64,
) -> Result<()> {
    let mut child = tokio::process::Command::new(&state.transcoder.ffmpeg)
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .context("FFmpeg isn't available on the server")?;
    let pid = child.id();
    let mut lines = BufReader::new(child.stdout.take().expect("piped stdout")).lines();
    let mut watch = tokio::time::interval(WATCH_EVERY);
    let mut stopped = false;
    loop {
        tokio::select! {
            line = lines.next_line() => match line {
                Ok(Some(line)) => {
                    if let (Some(total), Some(us)) = (
                        duration.filter(|d| *d > 0.0),
                        line.strip_prefix("out_time_us=").and_then(|v| v.trim().parse::<f64>().ok()),
                    ) {
                        let progress = (us / 1_000_000.0 / total).clamp(0.0, 0.99);
                        *state.optimized.progress.lock().expect("optimize lock") = Some((id, progress));
                        state.jobs.step_part(JOB, Some(format!("{title}: {:.0}%", progress * 100.0)), left, progress);
                    }
                }
                _ => break,
            },
            _ = watch.tick() => {
                let playing = busy(state) || state.jobs.paused(JOB);
                if playing != stopped {
                    signal(pid, playing);
                    stopped = playing;
                    if playing {
                        show_waiting(state, JOB, NAME, PAUSE, left).await;
                    } else {
                        state.jobs.start(JOB, NAME, left, PAUSE);
                    }
                }
            }
        }
    }
    let output = child.wait_with_output().await?;
    if !output.status.success() {
        let message = String::from_utf8_lossy(&output.stderr);
        anyhow::bail!(
            "{}",
            message
                .lines()
                .last()
                .unwrap_or("the conversion failed")
                .trim()
        );
    }
    Ok(())
}

/// Stops (or resumes) FFmpeg where it is.
#[cfg(unix)]
fn signal(pid: Option<u32>, stop: bool) {
    if let Some(pid) = pid.and_then(|p| i32::try_from(p).ok()) {
        // SAFETY: a signal to the child this job spawned and still holds.
        unsafe { libc::kill(pid, if stop { libc::SIGSTOP } else { libc::SIGCONT }) };
    }
}

// shortcut: on Windows a conversion keeps going while something plays; suspending needs NtSuspendProcess.
#[cfg(not(unix))]
fn signal(_: Option<u32>, _: bool) {}

/// Removes kept files no version names (their library file was removed).
async fn remove_orphans(state: &AppState) {
    let Ok(mut entries) = tokio::fs::read_dir(dir(state)).await else {
        return;
    };
    let ids: Vec<i64> = sqlx::query_scalar("SELECT id FROM optimized_versions")
        .fetch_all(&state.db)
        .await
        .unwrap_or_default();
    while let Ok(Some(entry)) = entries.next_entry().await {
        let name = entry.file_name().to_string_lossy().into_owned();
        let id = name.split('.').next().and_then(|n| n.parse::<i64>().ok());
        if name.ends_with(".part.mp4") || id.is_none_or(|id| !ids.contains(&id)) {
            let _ = tokio::fs::remove_file(entry.path()).await;
        }
    }
}

/// What playback uses instead of the library file.
pub struct Chosen {
    pub path: PathBuf,
    pub target: Target,
    pub info: MediaInfo,
    pub decision: Decision,
    /// The library file's audio stream the copy's chosen track comes from.
    pub audio: Option<i64>,
}

/// A ready version of file `file_id` that plays without converting the video, when the library
/// file (planned as `decision`) would be: the TV one first, it looks better.
pub async fn for_playback(
    state: &AppState,
    file_id: i64,
    request: &PlaybackRequest,
    decision: &Decision,
) -> Result<Option<Chosen>> {
    // Burned subtitles need the library file's picture.
    if decision.method != Method::Transcode
        || decision.burn_subtitle.is_some()
        || decision.burn_text.is_some()
    {
        return Ok(None);
    }
    let rows: Vec<(i64, Target, String, String)> = sqlx::query_as(
        "SELECT o.id, o.target, o.info, o.audio FROM optimized_versions o
         JOIN media_files f ON f.id = o.file_id
         WHERE o.file_id = ? AND o.status = 'ready' AND o.source_modified = f.modified_at
         ORDER BY o.target = 'phone'",
    )
    .bind(file_id)
    .fetch_all(&state.db)
    .await?;
    let wanted = decision.audio.as_ref().map(|(index, _)| *index);
    for (id, target, made, audio) in rows {
        let (Ok(made), Ok(audio)) = (
            serde_json::from_str::<MediaInfo>(&made),
            serde_json::from_str::<Vec<i64>>(&audio),
        ) else {
            continue;
        };
        let path = path(state, id);
        if !path.exists() {
            continue;
        }
        // The copy's track for the audio asked for (its tracks are in `audio`'s order).
        let track = match wanted {
            Some(index) => match audio.iter().position(|a| *a == index) {
                Some(n) => made.audio.get(n).map(|a| a.index),
                None => continue,
            },
            None => None,
        };
        let mut asked = request.clone();
        asked.audio_stream = track;
        asked.subtitle_stream = None;
        let Ok(mut chosen) = decide::decide(&made, &asked) else {
            continue;
        };
        if chosen.method == Method::Transcode {
            continue;
        }
        chosen.reasons.push(format!(
            "Its optimized version for {} plays, so nothing is converted now.",
            target.label()
        ));
        return Ok(Some(Chosen {
            path,
            target,
            info: made,
            decision: chosen,
            audio: wanted,
        }));
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn targets_ask_for_plain_h264_within_their_size() {
        let phone = Target::Phone.request();
        assert_eq!(phone.capabilities.max_height, Some(720));
        assert_eq!(phone.max_bitrate, Some(4_000_000));
        assert_eq!(phone.capabilities.max_audio_channels, Some(2));
        let tv = Target::Tv.request();
        assert_eq!(tv.capabilities.max_height, Some(1080));
        assert_eq!(tv.capabilities.video_codecs, ["h264"]);
    }
}
