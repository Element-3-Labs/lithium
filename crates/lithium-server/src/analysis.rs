//! Background analysis of media files, one at a time: media info, then seek preview thumbnails.

use std::collections::{HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use anyhow::{Context, Result};
use tokio::sync::Notify;
use tracing::{info, warn};

use crate::AppState;
use crate::auth::NOW;

/// Seconds between two thumbnails.
pub const INTERVAL: u32 = 10;
/// Tiles per sheet, across and down.
pub const COLUMNS: u32 = 10;
pub const ROWS: u32 = 10;
/// Tile width in pixels; the height follows the picture.
const WIDTH: u32 = 320;
/// Prioritized files kept at most, so clients can't grow the queue without bound.
const MAX_FIRST: usize = 100;
/// Playing counts as busy for this long after the last direct-stream request.
const QUIET: Duration = Duration::from_secs(60);
/// How often a waiting or running job checks for playback.
const CHECK_EVERY: Duration = Duration::from_secs(5);

/// Wakes the worker and holds files that a client is waiting for.
#[derive(Default)]
pub struct Analysis {
    wake: Notify,
    first: Mutex<VecDeque<i64>>,
    /// Last direct-stream request: playback reads the same disks, so analysis waits for it.
    played: Mutex<Option<Instant>>,
}

impl Analysis {
    /// Makes this file next (a client is playing it), then wakes the worker.
    pub fn prioritize(&self, file_id: i64) {
        {
            let mut first = self.first.lock().unwrap_or_else(|e| e.into_inner());
            if !first.contains(&file_id) {
                if first.len() >= MAX_FIRST {
                    first.pop_front();
                }
                first.push_back(file_id);
            }
        }
        self.wake.notify_one();
    }

    /// Notes playback (a direct-stream request), which pauses analysis for a minute.
    pub fn playing(&self) {
        *self.played.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
    }

    /// Wakes the worker to look for new files.
    pub fn request(&self) {
        self.wake.notify_one();
    }

    fn take_first(&self) -> Option<i64> {
        self.first
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .pop_back()
    }
}

/// Runs the worker: at startup, after each finished library scan, and on `prioritize`.
pub fn spawn(state: AppState) {
    let mut events = state.events.subscribe();
    let listener = state.clone();
    tokio::spawn(async move {
        loop {
            match events.recv().await {
                Ok(message) => {
                    if let Ok(event) = serde_json::from_str::<serde_json::Value>(&message)
                        && event["type"] == "library.scan"
                        && event["data"]["state"] == "finished"
                    {
                        listener.analysis.request();
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                Err(tokio::sync::broadcast::error::RecvError::Closed) => return,
            }
        }
    });
    tokio::spawn(async move {
        loop {
            if let Err(e) = pass(&state).await {
                warn!(error = format!("{e:#}"), "media analysis stopped");
            }
            state.analysis.wake.notified().await;
        }
    });
}

/// Reads media info for every file without it, and makes thumbnails for every video file
/// without them; a file a client is waiting for goes first.
async fn pass(state: &AppState) -> Result<()> {
    let root = state.data_dir.join("thumbnails");
    remove_orphans(state, &root).await?;
    loop {
        let left = left(state).await?;
        if left == 0 {
            state.jobs.finish(JOB, "done");
        } else if busy(state) {
            state.jobs.wait(JOB, NAME, "something playing", left, PAUSE);
        } else {
            state.jobs.start(JOB, NAME, left, PAUSE);
        }
        state.jobs.hold(JOB).await;
        let first = state.analysis.take_first();
        if first.is_none()
            && let Some((id, path)) = next_unprobed(state).await?
        {
            while busy(state) {
                tokio::time::sleep(CHECK_EVERY).await;
            }
            probe(state, id, Path::new(&path)).await?;
            continue;
        }
        let Some((id, path)) = next_file(state, first).await? else {
            if first.is_some() {
                continue;
            }
            state
                .jobs
                .finish(JOB, if left > 0 { "incomplete" } else { "done" });
            return Ok(());
        };
        while busy(state) {
            tokio::time::sleep(CHECK_EVERY).await;
        }
        make(state, &root, id, Path::new(&path)).await?;
    }
}

/// Its job on the Jobs page.
const JOB: &str = "analysis";
const NAME: &str = "Reading files and making previews";
const PAUSE: &[crate::jobs::Control] = &[crate::jobs::Control::Pause];

/// Files left to read, and videos left without thumbnails.
async fn left(state: &AppState) -> Result<i64> {
    Ok(sqlx::query_scalar(
        "SELECT (SELECT count(*) FROM media_files WHERE probe IS NULL AND probe_error IS NULL)
              + (SELECT count(*) FROM media_files f JOIN libraries l ON l.id = f.library_id
                  LEFT JOIN thumbnails t ON t.file_id = f.id
                  WHERE t.file_id IS NULL AND l.kind IN ('movies', 'shows'))",
    )
    .fetch_one(&state.db)
    .await?)
}

/// The newest file never read by ffprobe.
async fn next_unprobed(state: &AppState) -> Result<Option<(i64, String)>> {
    Ok(sqlx::query_as(
        "SELECT id, path FROM media_files WHERE probe IS NULL AND probe_error IS NULL
         ORDER BY id DESC LIMIT 1",
    )
    .fetch_optional(&state.db)
    .await?)
}

/// Reads and caches a file's media info (the same cache playback uses), or records why not.
/// Errors only when ffprobe is missing or the database fails.
async fn probe(state: &AppState, id: i64, path: &Path) -> Result<()> {
    let input = std::path::PathBuf::from(state.shares.input(&path.to_string_lossy()));
    let (probe, error) = match crate::media::probe(&state.ffprobe, &input).await {
        Ok(info) => (Some(serde_json::to_string(&info)?), None),
        Err(e @ crate::media::ProbeError::NotInstalled(_)) => return Err(e.into()),
        Err(crate::media::ProbeError::NotMedia(reason)) => (None, Some(reason)),
        Err(crate::media::ProbeError::Other(e)) => (None, Some(format!("{e:#}"))),
    };
    if let Some(error) = &error {
        warn!(file_id = id, path = %path.display(), error, "no media info");
    }
    sqlx::query("UPDATE media_files SET probe = ?, probe_error = ? WHERE id = ?")
        .bind(probe)
        .bind(error)
        .bind(id)
        .execute(&state.db)
        .await?;
    Ok(())
}

/// Something is playing: a conversion session, or a direct stream within the last minute.
fn busy(state: &AppState) -> bool {
    let streamed = *state
        .analysis
        .played
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    streamed.is_some_and(|at| at.elapsed() < QUIET) || !state.transcoder.active().is_empty()
}

/// The given file, or else the newest one, when it is a video without thumbnails.
async fn next_file(state: &AppState, only: Option<i64>) -> Result<Option<(i64, String)>> {
    Ok(sqlx::query_as(
        "SELECT f.id, f.path FROM media_files f
         JOIN libraries l ON l.id = f.library_id
         LEFT JOIN thumbnails t ON t.file_id = f.id
         WHERE t.file_id IS NULL AND l.kind IN ('movies', 'shows') AND (?1 IS NULL OR f.id = ?1)
         ORDER BY f.id DESC LIMIT 1",
    )
    .bind(only)
    .fetch_optional(&state.db)
    .await?)
}

/// Deletes half-made sets and the sheets of files that are gone (their rows cascade).
async fn remove_orphans(state: &AppState, root: &Path) -> Result<()> {
    let Ok(mut entries) = tokio::fs::read_dir(root).await else {
        return Ok(());
    };
    let files: HashSet<i64> = sqlx::query_scalar("SELECT id FROM media_files")
        .fetch_all(&state.db)
        .await?
        .into_iter()
        .collect();
    while let Some(entry) = entries.next_entry().await? {
        let name = entry.file_name();
        let keep = name
            .to_str()
            .and_then(|n| n.parse::<i64>().ok())
            .is_some_and(|id| files.contains(&id));
        if !keep {
            tokio::fs::remove_dir_all(entry.path()).await.ok();
        }
    }
    Ok(())
}

/// Tiles FFmpeg made: one `showinfo` line per frame that went into the sheets.
pub fn tiles_made(stderr: &str) -> u32 {
    stderr
        .lines()
        .filter(|line| line.contains("Parsed_showinfo") && line.contains("] n:"))
        .count() as u32
}

/// Runs FFmpeg on one file and records the result. Errors only when the worker can't go on.
async fn make(state: &AppState, root: &Path, id: i64, path: &Path) -> Result<()> {
    let target = root.join(id.to_string());
    let tmp = root.join(format!("{id}.tmp"));
    tokio::fs::remove_dir_all(&tmp).await.ok();
    tokio::fs::create_dir_all(&tmp)
        .await
        .with_context(|| format!("cannot create {}", tmp.display()))?;

    let input = std::path::PathBuf::from(state.shares.input(&path.to_string_lossy()));
    let made = match sheets(&state.transcoder.ffmpeg, &input, &tmp, || busy(state)).await {
        Ok(Some(made)) => Ok(made),
        Ok(None) => Err("no video frames".to_owned()),
        Err(Failure::Busy) => {
            // Left without a record: the next pass makes it once playback stops.
            tokio::fs::remove_dir_all(&tmp).await.ok();
            return Ok(());
        }
        Err(Failure::Fatal(e)) => {
            tokio::fs::remove_dir_all(&tmp).await.ok();
            return Err(e);
        }
        Err(Failure::File(e)) => Err(e),
    };
    let made = match made {
        Ok(made) => made,
        Err(error) => {
            tokio::fs::remove_dir_all(&tmp).await.ok();
            warn!(file_id = id, path = %path.display(), error, "no preview thumbnails");
            sqlx::query(&format!(
                "INSERT OR REPLACE INTO thumbnails (file_id, state, error, created_at)
                 VALUES (?, 'failed', ?, {NOW})"
            ))
            .bind(id)
            .bind(error)
            .execute(&state.db)
            .await?;
            return Ok(());
        }
    };
    tokio::fs::remove_dir_all(&target).await.ok();
    tokio::fs::rename(&tmp, &target).await?;
    sqlx::query(&format!(
        "INSERT OR REPLACE INTO thumbnails
         (file_id, state, interval, width, height, columns, rows, count, sheets, created_at)
         VALUES (?, 'ready', ?, ?, ?, ?, ?, ?, ?, {NOW})"
    ))
    .bind(id)
    .bind(INTERVAL)
    .bind(made.width)
    .bind(made.height)
    .bind(COLUMNS)
    .bind(ROWS)
    .bind(made.tiles)
    .bind(made.sheets)
    .execute(&state.db)
    .await?;
    info!(
        file_id = id,
        sheets = made.sheets,
        "preview thumbnails made"
    );
    Ok(())
}

enum Failure {
    /// This file can't be done; record it and go on.
    File(String),
    /// Playback started; FFmpeg was stopped.
    Busy,
    /// Nothing can be done (FFmpeg missing, disk error); stop the pass.
    Fatal(anyhow::Error),
}

struct Made {
    sheets: u32,
    tiles: u32,
    width: u32,
    height: u32,
}

/// Writes `sheetNNN.jpg` into `out`; `None` when the file has no video.
async fn sheets(
    ffmpeg: &Path,
    input: &Path,
    out: &Path,
    busy: impl Fn() -> bool,
) -> Result<Option<Made>, Failure> {
    let run = tokio::process::Command::new(ffmpeg)
        // `info`: `showinfo` counts the tiles at that level.
        .args(["-hide_banner", "-nostats", "-v", "info", "-nostdin"])
        .args(["-skip_frame", "nokey", "-i"])
        .arg(input)
        // `V`: the picture, not an attached cover.
        .args(["-map", "0:V:0", "-an", "-sn", "-dn", "-vf"])
        .arg(format!(
            "fps=1/{INTERVAL},scale={WIDTH}:-2,showinfo,tile={COLUMNS}x{ROWS}"
        ))
        .args(["-q:v", "5", "-start_number", "0"])
        .arg(out.join("sheet%03d.jpg"))
        .kill_on_drop(true)
        .output();
    tokio::pin!(run);
    let output = loop {
        tokio::select! {
            output = &mut run => break output,
            // Returning drops `run`, which kills FFmpeg.
            _ = tokio::time::sleep(CHECK_EVERY) => if busy() { return Err(Failure::Busy) },
        }
    }
    .map_err(|e| Failure::Fatal(anyhow::Error::new(e).context("cannot run ffmpeg")))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let last = stderr.lines().last().unwrap_or("ffmpeg failed").to_owned();
        return Err(Failure::File(last));
    }
    let sheets = std::fs::read_dir(out)
        .map_err(|e| Failure::Fatal(e.into()))?
        .count() as u32;
    let tiles = tiles_made(&String::from_utf8_lossy(&output.stderr));
    if sheets == 0 || tiles == 0 {
        return Ok(None);
    }
    let (w, h) = image::image_dimensions(sheet_path(out, 0))
        .map_err(|e| Failure::File(format!("unreadable sheet: {e}")))?;
    Ok(Some(Made {
        sheets,
        tiles: tiles.min(sheets * COLUMNS * ROWS),
        width: w / COLUMNS,
        height: h / ROWS,
    }))
}

/// Sheet `n` of a file's thumbnails folder.
pub fn sheet_path(dir: &Path, n: u32) -> PathBuf {
    dir.join(format!("sheet{n:03}.jpg"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_the_frames_that_went_into_the_sheets() {
        let stderr = "Input #0, matroska,webm, from 'a.mkv':
[Parsed_showinfo_2 @ 0x1] config in time_base: 1/1000, frame_rate: 1/10
[Parsed_showinfo_2 @ 0x1] n:   0 pts:      0 pts_time:0
[Parsed_showinfo_2 @ 0x1] n:   1 pts:     10 pts_time:10
[out#0/image2 @ 0x2] video:12KiB";
        assert_eq!(tiles_made(stderr), 2);
        assert_eq!(tiles_made(""), 0);
    }

    #[test]
    fn prioritized_files_come_newest_first_without_duplicates() {
        let analysis = Analysis::default();
        analysis.prioritize(1);
        analysis.prioritize(2);
        analysis.prioritize(1);
        assert_eq!(analysis.take_first(), Some(2));
        assert_eq!(analysis.take_first(), Some(1));
        assert_eq!(analysis.take_first(), None);
    }
}
