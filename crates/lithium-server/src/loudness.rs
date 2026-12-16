//! Volume leveling (ReplayGain): a background job measures every song's loudness with ffmpeg's
//! EBU R128 meter, one file at a time, newest first, waiting while anything plays (as the media
//! info job does); each album's loudness follows from its songs'. The API gives each song the gain
//! that brings it to the ReplayGain 2.0 reference ([`track_gain`], [`album_gain`]); the apps apply
//! it, or ask the server to when they can't (`PlaybackRequest::gain_db`).

use std::path::Path;
use std::time::Duration;

use anyhow::{Context, Result, bail};
use tracing::warn;

use crate::AppState;
use crate::analysis::{busy, show_waiting, wait_for_playback};

/// Its job on the Jobs page.
pub(crate) const JOB: &str = "loudness";
const NAME: &str = "Measuring loudness";
const PAUSE: &[crate::jobs::Control] = &[crate::jobs::Control::Pause];
/// A song longer than this (a two-hour mix) is given up on rather than holding the job.
const TIMEOUT: Duration = Duration::from_secs(600);

/// The gain in dB, as SQL, that brings a song (or an album) measured at `loudness` LUFS to the
/// ReplayGain 2.0 reference (−18 LUFS), kept so its true `peak` stays under −1 dBTP and a near
/// silent one isn't raised more than 20 dB; null while unmeasured.
pub(crate) fn gain_sql(loudness: &str, peak: &str) -> String {
    format!("round(min(-18.0 - {loudness}, -1.0 - coalesce({peak}, -100.0), 20.0), 2)")
}

/// [`crate::api::items::Item::track_gain`] of the row `i`: its newest file's.
pub(crate) fn track_gain() -> String {
    format!(
        "CASE WHEN i.kind = 'track' THEN (SELECT {} FROM media_files f WHERE f.item_id = i.id ORDER BY f.id DESC LIMIT 1) END",
        gain_sql("f.loudness", "f.loudness_peak")
    )
}

/// [`crate::api::items::Item::album_gain`] of the row `i`: its album's.
pub(crate) fn album_gain() -> String {
    format!(
        "CASE WHEN i.kind = 'track' THEN (SELECT {} FROM items a WHERE a.id = i.parent_id) END",
        gain_sql("a.album_loudness", "a.album_peak")
    )
}

/// Runs the job: at startup and whenever it's woken (after a library scan).
pub fn spawn(state: AppState) {
    tokio::spawn(async move {
        loop {
            let Some(done) = state.jobs.while_on(JOB, pass(&state)).await else {
                continue;
            };
            if let Err(e) = done {
                warn!(error = format!("{e:#}"), "loudness measuring stopped");
            }
            state.loudness.notified().await;
        }
    });
}

/// Measures every song file not measured yet, newest first (public for the tests).
pub async fn pass(state: &AppState) -> Result<()> {
    loop {
        let left = left(state).await?;
        if left == 0 {
            state.jobs.finish(JOB, "done");
            return Ok(());
        } else if busy(state) {
            show_waiting(state, JOB, NAME, PAUSE, left).await;
        } else {
            state.jobs.start(JOB, NAME, left, PAUSE);
        }
        state.jobs.hold(JOB).await;
        let Some((id, item_id, path)) = next(state).await? else {
            state.jobs.finish(JOB, "done");
            return Ok(());
        };
        wait_for_playback(state, JOB, NAME, PAUSE, left).await;
        let input = state.shares.input(&path);
        let (loudness, peak, error) =
            match measure(&state.transcoder.ffmpeg, Path::new(&input)).await {
                Ok((loudness, peak)) => (Some(loudness), peak, None),
                Err(e) => {
                    warn!(
                        file_id = id,
                        path,
                        error = format!("{e:#}"),
                        "loudness not measured"
                    );
                    (None, None, Some(format!("{e:#}")))
                }
            };
        sqlx::query("UPDATE media_files SET loudness = ?, loudness_peak = ?, loudness_error = ? WHERE id = ?")
            .bind(loudness)
            .bind(peak)
            .bind(error)
            .bind(id)
            .execute(&state.db)
            .await?;
        update_album(state, item_id).await?;
    }
}

/// Song files to measure.
const TO_MEASURE: &str = "FROM media_files f JOIN items i ON i.id = f.item_id
     WHERE i.kind = 'track' AND f.loudness IS NULL AND f.loudness_error IS NULL";

async fn left(state: &AppState) -> Result<i64> {
    Ok(
        sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT count(*) {TO_MEASURE}")))
            .fetch_one(&state.db)
            .await?,
    )
}

/// The newest song file not measured yet: its id, its song's, its path.
async fn next(state: &AppState) -> Result<Option<(i64, i64, String)>> {
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT f.id, f.item_id, f.path {TO_MEASURE} ORDER BY f.id DESC LIMIT 1"
    )))
    .fetch_optional(&state.db)
    .await?)
}

/// Integrated loudness (LUFS) and true peak (dBTP; none when silent) of a file's first audio stream.
async fn measure(ffmpeg: &Path, input: &Path) -> Result<(f64, Option<f64>)> {
    let run = tokio::process::Command::new(ffmpeg)
        .args(["-nostdin", "-nostats", "-hide_banner", "-i"])
        .arg(input)
        .args([
            "-map",
            "0:a:0",
            "-af",
            "ebur128=peak=true:framelog=verbose",
            "-f",
            "null",
            "-",
        ])
        .kill_on_drop(true)
        .output();
    let output = tokio::time::timeout(TIMEOUT, run)
        .await
        .context("took over 10 minutes")?
        .with_context(|| format!("cannot run {}", ffmpeg.display()))?;
    let log = String::from_utf8_lossy(&output.stderr);
    if !output.status.success() {
        bail!("ffmpeg failed: {}", log.lines().last().unwrap_or_default());
    }
    parse_summary(&log).context("no loudness summary from ffmpeg")
}

/// The loudness and true peak of the "Summary" ffmpeg's `ebur128` filter logs at the end.
fn parse_summary(log: &str) -> Option<(f64, Option<f64>)> {
    let summary = &log[log.rfind("Summary:")?..];
    let value = |label: &str| {
        summary.lines().find_map(|line| {
            let rest = line.trim().strip_prefix(label)?;
            rest.split_whitespace().next().map(str::to_owned)
        })
    };
    let loudness: f64 = value("I:")?.parse().ok()?;
    // A silent file has no peak ("-inf").
    let peak = value("Peak:")
        .and_then(|p| p.parse::<f64>().ok())
        .filter(|p| p.is_finite());
    Some((loudness, peak))
}

/// Recomputes the loudness of song `item_id`'s album from its measured songs: their energy mean,
/// weighted by length (a long quiet song counts more than a short one), and their highest peak.
async fn update_album(state: &AppState, item_id: i64) -> Result<()> {
    let Some(album) = sqlx::query_scalar::<_, Option<i64>>(
        "SELECT a.id FROM items t JOIN items a ON a.id = t.parent_id WHERE t.id = ? AND a.kind = 'album'",
    )
    .bind(item_id)
    .fetch_optional(&state.db)
    .await?
    .flatten() else {
        return Ok(());
    };
    // Each song's newest measured file.
    let songs: Vec<(f64, Option<f64>, Option<f64>)> = sqlx::query_as(
        "SELECT f.loudness, f.loudness_peak, CAST(json_extract(f.probe, '$.duration') AS REAL)
         FROM items t JOIN media_files f ON f.id = (
             SELECT g.id FROM media_files g WHERE g.item_id = t.id AND g.loudness IS NOT NULL ORDER BY g.id DESC LIMIT 1)
         WHERE t.parent_id = ?",
    )
    .bind(album)
    .fetch_all(&state.db)
    .await?;
    let (loudness, peak) = album_loudness(&songs);
    sqlx::query("UPDATE items SET album_loudness = ?, album_peak = ? WHERE id = ?")
        .bind(loudness)
        .bind(peak)
        .bind(album)
        .execute(&state.db)
        .await?;
    Ok(())
}

/// An album's loudness and peak from its songs' (loudness, peak, length in seconds).
fn album_loudness(songs: &[(f64, Option<f64>, Option<f64>)]) -> (Option<f64>, Option<f64>) {
    let weight = |length: Option<f64>| length.filter(|l| *l > 0.0).unwrap_or(1.0);
    let total: f64 = songs.iter().map(|s| weight(s.2)).sum();
    if songs.is_empty() || total <= 0.0 {
        return (None, None);
    }
    let energy: f64 = songs
        .iter()
        .map(|s| weight(s.2) * 10f64.powf(s.0 / 10.0))
        .sum::<f64>()
        / total;
    let peak = songs.iter().filter_map(|s| s.1).reduce(f64::max);
    (Some(10.0 * energy.log10()), peak)
}

#[cfg(test)]
mod tests {
    use super::{album_loudness, parse_summary};

    const LOG: &str = "[Parsed_ebur128_0 @ 0x6000] Summary:

  Integrated loudness:
    I:         -16.4 LUFS
    Threshold: -26.6 LUFS

  Loudness range:
    LRA:         6.6 LU
    Threshold: -36.8 LUFS
    LRA low:   -20.9 LUFS
    LRA high:  -14.3 LUFS

  True peak:
    Peak:       -0.4 dBFS
";

    #[test]
    fn reads_the_summary() {
        assert_eq!(parse_summary(LOG), Some((-16.4, Some(-0.4))));
        assert_eq!(
            parse_summary(&LOG.replace("-0.4 dBFS", "-inf dBFS")),
            Some((-16.4, None))
        );
        assert_eq!(parse_summary("no summary here"), None);
    }

    #[test]
    fn an_album_is_its_songs_energy_mean_weighted_by_length() {
        // Two songs as long as each other, 10 dB apart: the album is nearer the louder one.
        let (loudness, peak) = album_loudness(&[
            (-10.0, Some(-1.0), Some(200.0)),
            (-20.0, Some(-3.0), Some(200.0)),
        ]);
        assert!((loudness.unwrap() - -12.6).abs() < 0.05, "{loudness:?}");
        assert_eq!(peak, Some(-1.0));
        // A long quiet song weighs more.
        let (longer, _) = album_loudness(&[(-10.0, None, Some(100.0)), (-20.0, None, Some(900.0))]);
        assert!(longer.unwrap() < -15.0);
        assert_eq!(album_loudness(&[]), (None, None));
    }
}
