//! Background analysis of media files, one at a time: media info read by ffprobe.

use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use anyhow::Result;
use serde::Serialize;
use tokio::sync::Notify;
use tracing::warn;
use utoipa::ToSchema;

use crate::AppState;

/// Playing counts as busy for this long after the last direct-stream request.
const QUIET: Duration = Duration::from_secs(60);
/// How often a waiting or running job checks for playback.
const CHECK_EVERY: Duration = Duration::from_secs(5);

/// Wakes the worker and notes playback, which it waits for.
#[derive(Default)]
pub struct Analysis {
    wake: Notify,
    /// Direct-stream requests of the last minute: playback reads the same disks, so analysis
    /// waits for it.
    played: Mutex<Vec<Read>>,
}

/// A file read directly: by whom, from which device session (or Subsonic app), and when last.
#[derive(Clone)]
struct Read {
    user_id: i64,
    file_id: i64,
    session: i64,
    client: Option<String>,
    at: Instant,
}

impl Analysis {
    /// Notes playback (a direct-stream request of `file_id` by `user_id`, from device `session`
    /// or Subsonic app `client`), which pauses analysis for a minute.
    pub fn playing(&self, user_id: i64, file_id: i64, session: i64, client: Option<&str>) {
        let mut played = self.played.lock().unwrap_or_else(|e| e.into_inner());
        played.retain(|r| r.at.elapsed() < QUIET && (r.user_id, r.file_id) != (user_id, file_id));
        played.push(Read {
            user_id,
            file_id,
            session,
            client: client.map(|c| c.chars().take(100).collect()),
            at: Instant::now(),
        });
    }

    /// The direct reads of the last minute.
    fn reads(&self) -> Vec<Read> {
        let played = self.played.lock().unwrap_or_else(|e| e.into_inner());
        played
            .iter()
            .filter(|r| r.at.elapsed() < QUIET)
            .cloned()
            .collect()
    }

    /// Wakes the worker to look for new files.
    pub fn request(&self) {
        self.wake.notify_one();
    }
}

/// Runs the worker: at startup and after each finished library scan.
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
                        listener.loudness.notify_one();
                        listener.markers.notify_one();
                        listener.sonic.wake.notify_one();
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                Err(tokio::sync::broadcast::error::RecvError::Closed) => return,
            }
        }
    });
    tokio::spawn(async move {
        loop {
            let Some(done) = state.jobs.while_on(JOB, pass(&state)).await else {
                continue;
            };
            if let Err(e) = done {
                warn!(error = format!("{e:#}"), "media analysis stopped");
            }
            state.analysis.wake.notified().await;
        }
    });
}

/// Reads media info for every file without it, newest first.
async fn pass(state: &AppState) -> Result<()> {
    loop {
        let left = left(state).await?;
        if left == 0 {
            state.jobs.finish(JOB, "done");
        } else if busy(state) {
            show_waiting(state, JOB, NAME, PAUSE, left).await;
        } else {
            state.jobs.start(JOB, NAME, left, PAUSE);
        }
        state.jobs.hold(JOB).await;
        let Some((id, path)) = next_unprobed(state).await? else {
            state.jobs.finish(JOB, "done");
            return Ok(());
        };
        wait_for_playback(state, JOB, NAME, PAUSE, left).await;
        probe(state, id, Path::new(&path)).await?;
    }
}

/// Its job on the Jobs page.
pub(crate) const JOB: &str = "analysis";
const NAME: &str = "Reading files";
const PAUSE: &[crate::jobs::Control] = &[crate::jobs::Control::Pause];

/// Files left to read.
async fn left(state: &AppState) -> Result<i64> {
    Ok(sqlx::query_scalar(
        "SELECT count(*) FROM media_files WHERE probe IS NULL AND probe_error IS NULL",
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
pub(crate) fn busy(state: &AppState) -> bool {
    !state.analysis.reads().is_empty() || !state.transcoder.active().is_empty()
}

/// Shows a background job (`job`, named `name`) waiting behind what plays now.
pub(crate) async fn show_waiting(
    state: &AppState,
    job: &str,
    name: &str,
    controls: &'static [crate::jobs::Control],
    left: i64,
) {
    // shortcut: a database error only blurs the reason ("something stops playing").
    let playing = playing_now(state).await.unwrap_or_default();
    state
        .jobs
        .wait(job, name, &behind(&playing), left, controls);
}

/// Waits while something plays, saying what at each check; the job runs again after.
pub(crate) async fn wait_for_playback(
    state: &AppState,
    job: &str,
    name: &str,
    controls: &'static [crate::jobs::Control],
    left: i64,
) {
    let mut waited = false;
    while busy(state) {
        show_waiting(state, job, name, controls, left).await;
        waited = true;
        tokio::time::sleep(CHECK_EVERY).await;
    }
    if waited {
        state.jobs.start(job, name, left, controls);
    }
}

/// Deletes the folder of the seek preview thumbnails older versions made, to give the disk
/// space back. Best effort: a failure is logged and tried again at the next start.
pub fn remove_old_previews(data_dir: &Path) {
    let dir = data_dir.join("thumbnails");
    if !dir.exists() {
        return;
    }
    match std::fs::remove_dir_all(&dir) {
        Ok(()) => tracing::info!(path = %dir.display(), "old preview thumbnails deleted"),
        Err(e) => warn!(path = %dir.display(), error = %e, "cannot delete old preview thumbnails"),
    }
}

/// How something plays.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum PlayingHow {
    /// A session re-encoding the video.
    Converting,
    /// A session repackaging the file as is (direct stream).
    Repackaging,
    /// A session playing the file as is (direct play).
    Direct,
    /// The file read directly, without a session, in the last minute.
    Read,
}

/// Something playing now, which background work waits for.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct PlayingNow {
    /// The person, by name.
    pub user: String,
    pub user_id: i64,
    /// The title ("Breaking Bad · Pilot" for an episode).
    pub title: String,
    /// Its item, for a link; none for a download's preview.
    pub item_id: Option<i64>,
    /// The device (its sign-in's name) or Subsonic app, when known.
    pub device: Option<String>,
    pub how: PlayingHow,
    /// Seconds since its last request.
    pub idle_seconds: u64,
}

/// What plays now: playback sessions, then files read directly that no session plays.
pub async fn playing_now(state: &AppState) -> Result<Vec<PlayingNow>> {
    let mut found: Vec<(i64, i64, i64, Option<String>, PlayingHow, u64)> = state
        .transcoder
        .active()
        .into_iter()
        .map(|s| {
            let how = match s.method {
                crate::playback::decide::Method::Transcode => PlayingHow::Converting,
                crate::playback::decide::Method::Remux => PlayingHow::Repackaging,
                crate::playback::decide::Method::Direct => PlayingHow::Direct,
            };
            (s.user_id, s.file_id, s.device, None, how, s.idle_seconds)
        })
        .collect();
    for read in state.analysis.reads() {
        if !found
            .iter()
            .any(|f| (f.0, f.1) == (read.user_id, read.file_id))
        {
            let idle = read.at.elapsed().as_secs();
            found.push((
                read.user_id,
                read.file_id,
                read.session,
                read.client,
                PlayingHow::Read,
                idle,
            ));
        }
    }
    found.sort_by_key(|f| f.5);
    let mut playing = Vec::with_capacity(found.len());
    for (user_id, file_id, session, client, how, idle_seconds) in found {
        let user: String = sqlx::query_scalar("SELECT display_name FROM users WHERE id = ?")
            .bind(user_id)
            .fetch_optional(&state.db)
            .await?
            .unwrap_or_else(|| "Someone".into());
        // A download's preview plays under its download's id, negated.
        let (item_id, title): (Option<i64>, String) = if file_id < 0 {
            let name: Option<String> =
                sqlx::query_scalar("SELECT name FROM downloads WHERE id = ?")
                    .bind(-file_id)
                    .fetch_optional(&state.db)
                    .await?;
            (None, name.unwrap_or_else(|| "a download".into()))
        } else {
            sqlx::query_as(
                "SELECT i.id, CASE WHEN i.kind = 'episode' AND s.title IS NOT NULL
                            THEN s.title || ' · ' || i.title ELSE i.title END
                 FROM media_files f JOIN items i ON i.id = f.item_id
                 LEFT JOIN items se ON se.id = i.parent_id AND i.kind = 'episode'
                 LEFT JOIN items s ON s.id = se.parent_id
                 WHERE f.id = ?",
            )
            .bind(file_id)
            .fetch_optional(&state.db)
            .await?
            .map_or((None, "a file".into()), |(id, title)| (Some(id), title))
        };
        let device = match client {
            Some(client) => Some(client),
            None => {
                sqlx::query_scalar("SELECT name FROM sessions WHERE id = ?")
                    .bind(session)
                    .fetch_optional(&state.db)
                    .await?
            }
        };
        playing.push(PlayingNow {
            user,
            user_id,
            title,
            item_id,
            device,
            how,
            idle_seconds,
        });
    }
    Ok(playing)
}

/// What a job waiting for playback starts after: "Alex is done playing Heat", "2 things stop
/// playing".
pub fn behind(playing: &[PlayingNow]) -> String {
    match playing {
        [] => "something stops playing".into(),
        [one] => format!("{} is done playing {}", one.user, one.title),
        many => format!("{} things stop playing", many.len()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn behind_names_one_or_counts_several() {
        let heat = PlayingNow {
            user: "Alex".into(),
            user_id: 1,
            title: "Heat".into(),
            item_id: Some(7),
            device: None,
            how: PlayingHow::Converting,
            idle_seconds: 3,
        };
        assert_eq!(
            behind(std::slice::from_ref(&heat)),
            "Alex is done playing Heat"
        );
        assert_eq!(behind(&[heat.clone(), heat]), "2 things stop playing");
        assert_eq!(behind(&[]), "something stops playing");
    }

    #[test]
    fn old_previews_are_deleted() {
        let data = tempfile::tempdir().unwrap();
        let sheets = data.path().join("thumbnails/7");
        std::fs::create_dir_all(&sheets).unwrap();
        std::fs::write(sheets.join("sheet000.jpg"), b"jpg").unwrap();
        remove_old_previews(data.path());
        assert!(!data.path().join("thumbnails").exists());
        // Nothing to delete is fine.
        remove_old_previews(data.path());
    }

    #[test]
    fn a_read_is_kept_once_per_person_and_file() {
        let analysis = Analysis::default();
        analysis.playing(1, 7, 3, None);
        analysis.playing(1, 7, 4, Some("Feishin"));
        analysis.playing(2, 7, 5, None);
        let reads = analysis.reads();
        assert_eq!(reads.len(), 2);
        assert_eq!(reads[0].client.as_deref(), Some("Feishin"));
    }
}
