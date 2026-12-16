//! Intro and credits detection: a background job finds where each episode's intro and credits
//! are, so the players offer "Skip intro" and "Skip credits" without markers in the files.
//!
//! A chapter named like an intro or the credits is taken as is (movies too). Otherwise the
//! episodes of a season are compared by sound: FFmpeg decodes the first 10 minutes and the last
//! 5 of each, a fingerprint describes every tenth of a second (how the energy moves between
//! frequency bands, which survives re-encoding), and the longest stretch two episodes share is
//! their intro (in the opening) or their credits (in the ending). Like the other analysis jobs it
//! runs one season at a time, waiting while anything plays.

use std::path::Path;
use std::time::Duration;

use anyhow::{Context, Result, bail};
use serde::{Deserialize, Serialize};
use tracing::warn;
use utoipa::ToSchema;

use crate::AppState;
use crate::analysis::{busy, show_waiting, wait_for_playback};

pub(crate) const JOB: &str = "markers";
const NAME: &str = "Finding intros and credits";
const PAUSE: &[crate::jobs::Control] = &[crate::jobs::Control::Pause];
/// One decode (10 minutes of a file on a slow share) given up after this.
const TIMEOUT: Duration = Duration::from_secs(300);

/// Audio is decoded to mono at this rate: enough for the bands below 2.7 kHz the prints use.
const RATE: usize = 5512;
const FRAME: usize = 1024;
const HOP: usize = 512;
/// Fingerprints per second.
const PER_SECOND: f64 = RATE as f64 / HOP as f64;
/// Where intros are looked for, and credits.
const HEAD: f64 = 600.0;
const TAIL: f64 = 300.0;
const MIN_SHARED: f64 = 15.0;
const MAX_INTRO: f64 = 150.0;
/// Bits two prints may differ by and still match; stretches survive gaps this long (in prints).
const NEAR: u32 = 2;
const GAP: usize = 6;

/// An intro (from `start` to `end`) and where the credits start, in seconds of the file.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct Markers {
    pub intro: Option<Intro>,
    pub credits: Option<Credits>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct Intro {
    pub start: f64,
    pub end: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct Credits {
    pub start: f64,
}

/// File `id`'s markers, when the job found any.
pub async fn of_file(db: &sqlx::SqlitePool, id: i64) -> Result<Option<Markers>> {
    let row: Option<(Option<f64>, Option<f64>, Option<f64>)> = sqlx::query_as(
        "SELECT intro_start, intro_end, credits_start FROM media_files WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(db)
    .await?;
    Ok(row.and_then(|(start, end, credits)| {
        let markers = Markers {
            intro: start.zip(end).map(|(start, end)| Intro { start, end }),
            credits: credits.map(|start| Credits { start }),
        };
        (markers != Markers::default()).then_some(markers)
    }))
}

/// Runs the job: at startup and whenever it's woken (after a library scan).
pub fn spawn(state: AppState) {
    tokio::spawn(async move {
        loop {
            let Some(done) = state.jobs.while_on(JOB, pass(&state)).await else {
                continue;
            };
            if let Err(e) = done {
                warn!(
                    error = format!("{e:#}"),
                    "intro and credits detection stopped"
                );
            }
            state.markers.notified().await;
        }
    });
}

/// Episode and movie files not looked at yet.
const TO_CHECK: &str = "FROM media_files f JOIN items i ON i.id = f.item_id
     WHERE i.kind IN ('episode', 'movie') AND f.markers_checked = 0";

/// Looks at every file not looked at yet, a season (or a movie) at a time (public for the tests).
pub async fn pass(state: &AppState) -> Result<()> {
    loop {
        let left: i64 =
            sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT count(*) {TO_CHECK}")))
                .fetch_one(&state.db)
                .await?;
        if left == 0 {
            state.jobs.finish(JOB, "done");
            return Ok(());
        } else if busy(state) {
            show_waiting(state, JOB, NAME, PAUSE, left).await;
        } else {
            state.jobs.start(JOB, NAME, left, PAUSE);
        }
        state.jobs.hold(JOB).await;
        let Some((file, kind, season)): Option<(i64, String, Option<i64>)> =
            sqlx::query_as(sqlx::AssertSqlSafe(format!(
                "SELECT f.id, i.kind, i.parent_id {TO_CHECK} ORDER BY f.id DESC LIMIT 1"
            )))
            .fetch_optional(&state.db)
            .await?
        else {
            state.jobs.finish(JOB, "done");
            return Ok(());
        };
        wait_for_playback(state, JOB, NAME, PAUSE, left).await;
        // All the files of the episode's season (each episode against the others), or the movie's.
        let files: Vec<(i64, i64, String)> = match (kind.as_str(), season) {
            ("episode", Some(season)) => sqlx::query_as(
                "SELECT f.id, f.item_id, f.path
                 FROM media_files f JOIN items i ON i.id = f.item_id
                 WHERE i.parent_id = ? AND i.kind = 'episode' ORDER BY i.index_number, f.id",
            )
            .bind(season),
            _ => {
                sqlx::query_as("SELECT id, item_id, path FROM media_files WHERE id = ?").bind(file)
            }
        }
        .fetch_all(&state.db)
        .await?;
        let found = analyse(state, &files).await;
        for ((id, ..), markers) in files.iter().zip(found) {
            let markers = markers.unwrap_or_default();
            sqlx::query(
                "UPDATE media_files SET intro_start = ?, intro_end = ?, credits_start = ?, markers_checked = 1 WHERE id = ?",
            )
            .bind(markers.intro.map(|i| i.start))
            .bind(markers.intro.map(|i| i.end))
            .bind(markers.credits.map(|c| c.start))
            .bind(id)
            .execute(&state.db)
            .await?;
        }
    }
}

/// Each file's markers: its chapters', else what it shares with the season's other episodes.
async fn analyse(state: &AppState, files: &[(i64, i64, String)]) -> Vec<Option<Markers>> {
    let (mut chapters, mut durations) = (Vec::new(), Vec::new());
    for (id, _, path) in files {
        let input = state.shares.input(path);
        let (markers, duration) = match read_chapters(&state.ffprobe, Path::new(&input)).await {
            Ok(found) => found,
            Err(e) => {
                warn!(file_id = id, error = format!("{e:#}"), "chapters not read");
                (Markers::default(), None)
            }
        };
        chapters.push(markers);
        durations.push(duration);
    }
    // shortcut: no fade-to-black detection, so a movie's credits come from its chapters only;
    // ffmpeg's blackdetect on its last minutes would cover chapterless movies.
    // Episodes whose chapters say both need no listening.
    let needed = files.len() > 1
        && chapters
            .iter()
            .any(|c| c.intro.is_none() || c.credits.is_none());
    let mut prints = Vec::new();
    if needed {
        for ((id, _, path), duration) in files.iter().zip(&durations) {
            let input = state.shares.input(path);
            // A short file's opening and ending don't overlap: each is at most 40% of it.
            let length = duration.unwrap_or(HEAD + TAIL);
            let (head_len, tail_len) = (HEAD.min(length * 0.4), TAIL.min(length * 0.4));
            let head = decode(&state.transcoder.ffmpeg, Path::new(&input), head_len, false).await;
            let tail = decode(&state.transcoder.ffmpeg, Path::new(&input), tail_len, true).await;
            match (head, tail) {
                (Ok(head), Ok(tail)) => {
                    // The tail's first print, in seconds of the file.
                    let tail_at = (length - tail_len).max(0.0);
                    prints.push(Some((phases(&head), phases(&tail), tail_at)));
                }
                (Err(e), _) | (_, Err(e)) => {
                    warn!(
                        file_id = id,
                        error = format!("{e:#}"),
                        "audio not read for intro detection"
                    );
                    prints.push(None);
                }
            }
        }
    }
    files
        .iter()
        .enumerate()
        .map(|(n, (_, item, ..))| {
            let mut markers = chapters[n];
            let Some(Some((head, tail, tail_at))) = prints.get(n) else {
                return Some(markers);
            };
            // Nearest episodes first: a season's intro can change halfway through.
            let mut others: Vec<usize> =
                (0..files.len()).filter(|&m| files[m].1 != *item).collect();
            others.sort_by_key(|&m| m.abs_diff(n));
            for m in others {
                let Some(Some((other_head, other_tail, _))) = prints.get(m) else {
                    continue;
                };
                if markers.intro.is_none()
                    && let Some((start, _, len)) = shared_any(&head[0], other_head)
                    && len as f64 / PER_SECOND <= MAX_INTRO
                {
                    let start = start as f64 / PER_SECOND;
                    markers.intro = Some(Intro {
                        start,
                        end: start + len as f64 / PER_SECOND,
                    });
                }
                if markers.credits.is_none()
                    && let Some((start, _, _)) = shared_any(&tail[0], other_tail)
                {
                    markers.credits = Some(Credits {
                        start: tail_at + start as f64 / PER_SECOND,
                    });
                }
                if markers.intro.is_some() && markers.credits.is_some() {
                    break;
                }
            }
            Some(markers)
        })
        .collect()
}

/// Mono 16-bit samples at [`RATE`] of the file's first audio stream: its first `seconds`, or
/// its last ones.
async fn decode(ffmpeg: &Path, input: &Path, seconds: f64, from_end: bool) -> Result<Vec<i16>> {
    let mut command = tokio::process::Command::new(ffmpeg);
    command.args(["-nostdin", "-hide_banner", "-loglevel", "error"]);
    match from_end {
        true => command.arg("-sseof").arg(format!("-{seconds}")),
        false => command.arg("-t").arg(seconds.to_string()),
    };
    command
        .arg("-i")
        .arg(input)
        .args([
            "-map",
            "0:a:0",
            "-ac",
            "1",
            "-ar",
            &RATE.to_string(),
            "-f",
            "s16le",
            "-",
        ])
        .kill_on_drop(true);
    let output = tokio::time::timeout(TIMEOUT, command.output())
        .await
        .context("took over 5 minutes")?
        .with_context(|| format!("cannot run {}", ffmpeg.display()))?;
    if !output.status.success() {
        bail!(
            "ffmpeg failed: {}",
            String::from_utf8_lossy(&output.stderr)
                .lines()
                .last()
                .unwrap_or_default()
        );
    }
    Ok(output
        .stdout
        .as_chunks::<2>()
        .0
        .iter()
        .map(|b| i16::from_le_bytes(*b))
        .collect())
}

/// Markers from the file's chapter names ("Intro", "Opening", "Credits", "Ending"…), and its length.
async fn read_chapters(ffprobe: &Path, input: &Path) -> Result<(Markers, Option<f64>)> {
    let run = tokio::process::Command::new(ffprobe)
        .args([
            "-v",
            "error",
            "-show_chapters",
            "-show_format",
            "-of",
            "json",
        ])
        .arg(input)
        .kill_on_drop(true)
        .output();
    let output = tokio::time::timeout(TIMEOUT, run)
        .await
        .context("took over 5 minutes")?
        .with_context(|| format!("cannot run {}", ffprobe.display()))?;
    if !output.status.success() {
        bail!(
            "ffprobe failed: {}",
            String::from_utf8_lossy(&output.stderr)
                .lines()
                .last()
                .unwrap_or_default()
        );
    }
    #[derive(Deserialize)]
    struct Probe {
        #[serde(default)]
        chapters: Vec<Chapter>,
        format: Option<Format>,
    }
    #[derive(Deserialize)]
    struct Format {
        duration: Option<String>,
    }
    #[derive(Deserialize)]
    struct Chapter {
        start_time: String,
        end_time: String,
        #[serde(default)]
        tags: std::collections::HashMap<String, String>,
    }
    let probe: Probe = serde_json::from_slice(&output.stdout).context("ffprobe's chapters")?;
    let markers = from_chapters(probe.chapters.iter().filter_map(|c| {
        Some((
            c.start_time.parse().ok()?,
            c.end_time.parse().ok()?,
            c.tags.get("title").map(String::as_str).unwrap_or(""),
        ))
    }));
    Ok((markers, probe.format.and_then(|f| f.duration?.parse().ok())))
}

/// Markers from chapters as (start, end, title).
fn from_chapters<'a>(chapters: impl Iterator<Item = (f64, f64, &'a str)>) -> Markers {
    let mut markers = Markers::default();
    for (start, end, title) in chapters {
        let title = title.trim().to_lowercase();
        let named = |words: &[&str]| {
            words.iter().any(|w| {
                title == *w
                    || title.starts_with(&format!("{w} "))
                    || title.ends_with(&format!(" {w}"))
            })
        };
        if markers.intro.is_none()
            && named(&[
                "intro",
                "opening",
                "op",
                "opening credits",
                "theme",
                "title sequence",
            ])
            && end > start
        {
            markers.intro = Some(Intro { start, end });
        } else if markers.credits.is_none()
            && named(&[
                "credits",
                "end credits",
                "ending",
                "ed",
                "outro",
                "closing credits",
            ])
        {
            markers.credits = Some(Credits { start });
        }
    }
    markers
}

/// A print per [`HOP`] samples: 16 bits telling, for neighbouring bands, whether their energy
/// difference grew since the previous frame. Near silence has none (it would match any silence).
fn fingerprint(samples: &[i16]) -> Vec<Option<u16>> {
    // 17 bands, evenly spaced in pitch from 300 Hz to 2 kHz, as FFT bins.
    let edges: Vec<usize> = (0..=17)
        .map(|b| {
            (300.0 * (2000.0f64 / 300.0).powf(b as f64 / 17.0) * FRAME as f64 / RATE as f64)
                as usize
        })
        .collect();
    let window: Vec<f32> = (0..FRAME)
        .map(|n| 0.5 - 0.5 * (2.0 * std::f32::consts::PI * n as f32 / FRAME as f32).cos())
        .collect();
    let mut previous: Option<[f32; 17]> = None;
    let mut prints = Vec::new();
    let mut start = 0;
    while start + FRAME <= samples.len() {
        let mut re: Vec<f32> = samples[start..start + FRAME]
            .iter()
            .zip(&window)
            .map(|(s, w)| *s as f32 * w)
            .collect();
        let mut im = vec![0.0; FRAME];
        fft(&mut re, &mut im);
        let mut bands = [0.0f32; 17];
        for (b, band) in bands.iter_mut().enumerate() {
            *band = (edges[b]..edges[b + 1].max(edges[b] + 1))
                .map(|k| re[k] * re[k] + im[k] * im[k])
                .sum();
        }
        let loud = bands.iter().sum::<f32>() > 1e9;
        prints.push(match previous {
            Some(before) if loud => Some((0..16).fold(0u16, |bits, b| {
                let grew = (bands[b] - bands[b + 1]) - (before[b] - before[b + 1]) > 0.0;
                bits | (u16::from(grew) << b)
            })),
            _ => None,
        });
        previous = Some(bands);
        start += HOP;
    }
    prints
}

/// Prints of `samples` from 0, ¼, ½ and ¾ of a hop on: two files' grids rarely line up, and noisy
/// sound half a hop apart prints differently.
fn phases(samples: &[i16]) -> Vec<Vec<Option<u16>>> {
    (0..4)
        .map(|k| fingerprint(samples.get(k * HOP / 4..).unwrap_or_default()))
        .collect()
}

/// [`shared`] between `a` and the phase of `b` that lines up best.
fn shared_any(a: &[Option<u16>], b: &[Vec<Option<u16>>]) -> Option<(usize, usize, usize)> {
    b.iter()
        .filter_map(|b| shared(a, b))
        .max_by_key(|(_, _, len)| *len)
}

/// In-place radix-2 FFT (`re.len()` a power of two).
fn fft(re: &mut [f32], im: &mut [f32]) {
    let n = re.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j |= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut len = 2;
    while len <= n {
        let angle = -2.0 * std::f32::consts::PI / len as f32;
        for chunk in (0..n).step_by(len) {
            for k in 0..len / 2 {
                let (sin, cos) = (angle * k as f32).sin_cos();
                let (a, b) = (chunk + k, chunk + k + len / 2);
                let (tr, ti) = (re[b] * cos - im[b] * sin, re[b] * sin + im[b] * cos);
                (re[b], im[b]) = (re[a] - tr, im[a] - ti);
                re[a] += tr;
                im[a] += ti;
            }
        }
        len <<= 1;
    }
}

/// The longest stretch `a` and `b` share, at least [`MIN_SHARED`] long: where it starts in each,
/// and its length, in prints.
fn shared(a: &[Option<u16>], b: &[Option<u16>]) -> Option<(usize, usize, usize)> {
    let close = |x: Option<u16>, y: Option<u16>| matches!((x, y), (Some(x), Some(y)) if (x ^ y).count_ones() <= NEAR);
    let mut best: Option<(usize, usize, usize)> = None;
    // `b`'s print `i + shift` lines up with `a`'s print `i`.
    for shift in -(a.len() as isize)..b.len() as isize {
        let (mut run, mut last) = (None::<usize>, 0);
        let from = (-shift).max(0) as usize;
        let to = a.len().min((b.len() as isize - shift).max(0) as usize);
        for i in from..to {
            if close(a[i], b[(i as isize + shift) as usize]) {
                if run.is_none_or(|_| i - last > GAP) {
                    run = Some(i);
                }
                last = i;
                let start = run.unwrap_or(i);
                let len = last - start + 1;
                if best.is_none_or(|(_, _, l)| len > l) {
                    best = Some((start, (start as isize + shift) as usize, len));
                }
            }
        }
    }
    best.filter(|(_, _, len)| *len as f64 / PER_SECOND >= MIN_SHARED)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Noise from `seed` (the same seed, the same sound), `seconds` long.
    fn noise(seed: u64, seconds: f64) -> Vec<i16> {
        let mut x = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (0..(seconds * RATE as f64) as usize)
            .map(|_| {
                x = x
                    .wrapping_mul(6364136223846793005)
                    .wrapping_add(1442695040888963407);
                ((x >> 48) as i16) / 2
            })
            .collect()
    }

    #[test]
    fn the_stretch_two_episodes_share_is_found_where_it_is_in_each() {
        let intro = noise(7, 30.0);
        let one: Vec<i16> = [noise(1, 20.0), intro.clone(), noise(2, 60.0)].concat();
        // Its grid half a hop off the first's.
        let two: Vec<i16> = [
            noise(3, 45.0 + 0.5 * HOP as f64 / RATE as f64),
            intro,
            noise(4, 40.0),
        ]
        .concat();
        let (a, b, len) = shared_any(&fingerprint(&one), &phases(&two)).unwrap();
        let seconds = |prints: usize| prints as f64 / PER_SECOND;
        assert!((seconds(a) - 20.0).abs() < 0.5, "{}", seconds(a));
        assert!((seconds(b) - 45.0).abs() < 0.5, "{}", seconds(b));
        assert!((seconds(len) - 30.0).abs() < 1.0, "{}", seconds(len));
    }

    #[test]
    fn nothing_shared_or_too_short_is_no_stretch() {
        let one = fingerprint(&[noise(1, 30.0), noise(9, 10.0)].concat());
        let two = fingerprint(&[noise(2, 30.0), noise(9, 10.0)].concat());
        assert_eq!(shared(&one, &two), None);
        // Silence matches nothing.
        assert_eq!(
            shared(
                &fingerprint(&vec![0; RATE * 40]),
                &fingerprint(&vec![0; RATE * 40])
            ),
            None
        );
    }

    #[test]
    fn chapters_named_intro_and_credits() {
        let markers = from_chapters(
            [
                (0.0, 60.0, "Prologue"),
                (60.0, 150.0, "Opening"),
                (150.0, 1300.0, "Part A"),
                (1300.0, 1400.0, "End Credits"),
            ]
            .into_iter(),
        );
        assert_eq!(
            markers.intro,
            Some(Intro {
                start: 60.0,
                end: 150.0
            })
        );
        assert_eq!(markers.credits, Some(Credits { start: 1300.0 }));
        assert_eq!(
            from_chapters(
                [
                    (0.0, 10.0, "Chapter 1"),
                    (10.0, 20.0, "Introduction to Paris")
                ]
                .into_iter()
            ),
            Markers::default()
        );
    }
}
