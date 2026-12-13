//! Sync to the voices: lines a subtitle's cues up with where people speak in the film.
//!
//! Two short windows of the audio are decoded (16 kHz mono, a fast seek to each: a film on a share
//! is read only there): from the first lines, for the offset, and near the end, which catches a
//! release at another speed and confirms the first wasn't fooled (an intro, music). In each, speech is where the sound is louder than the window's quiet parts;
//! the cues, scaled by a candidate speed, slide over it, and the offset where they line up best is
//! that window's. The speed whose windows agree, and their offset, are the track's timing.

use std::path::Path;
use std::time::Duration;

use anyhow::{Context, Result, bail};
use tokio::sync::Semaphore;

use super::timing::{self, Source, Timing};
use crate::AppState;

const RATE: usize = 16_000;
/// Samples per frame (10 ms).
const FRAME: usize = RATE / 100;
/// Frames per coarse step (100 ms).
const STEP: usize = 10;
/// How far either way the cues may be off (s).
const RANGE: f64 = 120.0;
/// The first window, from just before the first line, and the one near the end (s).
const FIRST: f64 = 180.0;
const LAST: f64 = 120.0;
/// From this length a film gets its second window (s).
const TWO_FROM: f64 = 900.0;
/// Pauses shorter than this inside speech count as speech, as a cue spans them (s).
const GAP: f64 = 0.3;
/// Windows agree when their offsets are this close (s).
const AGREE: f64 = 0.3;
/// The usual speed changes between releases (PAL 25 fps against 23.976 or 24 fps).
const SPEEDS: [f64; 5] = [
    1.0,
    25.0 / 23.976,
    23.976 / 25.0,
    24.0 / 23.976,
    23.976 / 24.0,
];
const DECODE_WAIT: Duration = Duration::from_secs(300);

/// One sync at a time: each decodes audio and keeps a core busy.
static RUNNING: Semaphore = Semaphore::const_new(1);

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Found {
    /// Seconds; positive shows the cues later.
    pub offset: f64,
    pub speed: f64,
}

/// Cue spans (s) of WebVTT or SubRip text.
pub fn cues(text: &str) -> Vec<(f64, f64)> {
    let mut spans: Vec<(f64, f64)> = text
        .lines()
        .filter_map(|line| {
            let (from, rest) = line.split_once("-->")?;
            let to = rest.split_whitespace().next()?;
            Some((seconds(from.trim())?, seconds(to)?))
        })
        .filter(|(from, to)| to > from)
        .collect();
    spans.sort_by(|a, b| a.0.total_cmp(&b.0));
    spans
}

/// `01:02:03.456`, `02:03,456` (SubRip's comma) or `3.5`.
fn seconds(time: &str) -> Option<f64> {
    time.replace(',', ".")
        .split(':')
        .try_fold(0.0, |total, part| {
            Some(total * 60.0 + part.parse::<f64>().ok()?)
        })
}

/// Speech (1) or not (0) per 10 ms frame of 16 kHz mono samples: louder than halfway (in log
/// energy) between the window's quiet and loud parts, short pauses filled.
pub fn speech(pcm: &[i16]) -> Vec<f32> {
    let energy: Vec<f64> = pcm
        .as_chunks::<FRAME>()
        .0
        .iter()
        .map(|frame| {
            let sum: f64 = frame.iter().map(|&s| f64::from(s) * f64::from(s)).sum();
            (sum / FRAME as f64 + 1.0).ln()
        })
        .collect();
    if energy.is_empty() {
        return Vec::new();
    }
    let mut sorted = energy.clone();
    sorted.sort_by(f64::total_cmp);
    let at = |q: f64| sorted[((sorted.len() - 1) as f64 * q) as usize];
    let threshold = (at(0.2) + at(0.9)) / 2.0;
    let mut speech: Vec<f32> = energy
        .iter()
        .map(|&e| if e > threshold { 1.0 } else { 0.0 })
        .collect();
    // Short pauses between words are speech too.
    let gap = (GAP * 100.0) as usize;
    let mut last = None;
    for i in 0..speech.len() {
        if speech[i] == 0.0 {
            continue;
        }
        if let Some(previous) = last
            && i - previous <= gap
        {
            speech[previous..i].fill(1.0);
        }
        last = Some(i);
    }
    speech
}

/// The offset (s) that best lines `cues` (scaled by `speed`) up with `speech` (10 ms frames from
/// `start`), and how much it stands out: `None` when nothing does.
fn window_offset(speech: &[f32], start: f64, cues: &[(f64, f64)], speed: f64) -> Option<f64> {
    let scaled: Vec<(f64, f64)> = cues.iter().map(|&(a, b)| (a * speed, b * speed)).collect();
    // Coarse: 100 ms steps over ±RANGE.
    let bins: Vec<f64> = speech
        .chunks(STEP)
        .map(|c| c.iter().map(|&v| f64::from(v)).sum::<f64>() / c.len() as f64)
        .collect();
    let mean = bins.iter().sum::<f64>() / bins.len().max(1) as f64;
    let centered: Vec<f64> = bins.iter().map(|b| b - mean).collect();
    let reach = (RANGE * 10.0) as usize;
    let shown = |u: f64| -> f64 {
        // Whether a scaled cue is shown at subtitle-free time `u` (the cues before any offset).
        let i = scaled.partition_point(|&(a, _)| a <= u);
        f64::from(u8::from(i > 0 && scaled[i - 1].1 > u))
    };
    // Cues at each 100 ms from `start - RANGE` to `start + window + RANGE`: offset `o` reads them `o` back.
    let curve: Vec<f64> = (0..centered.len() + 2 * reach + 1)
        .map(|j| shown(start - RANGE + j as f64 * 0.1 + 0.05))
        .collect();
    let scores: Vec<f64> = (0..=2 * reach)
        .map(|m| {
            centered
                .iter()
                .enumerate()
                .map(|(k, s)| s * curve[k + 2 * reach - m])
                .sum()
        })
        .collect();
    let (best, &peak) = scores
        .iter()
        .enumerate()
        .max_by(|a, b| a.1.total_cmp(b.1))?;
    let average = scores.iter().sum::<f64>() / scores.len() as f64;
    let spread =
        (scores.iter().map(|s| (s - average).powi(2)).sum::<f64>() / scores.len() as f64).sqrt();
    // Stands out: far above the others, and clearly above the best match a second or more away.
    let second = scores
        .iter()
        .enumerate()
        .filter(|(m, _)| m.abs_diff(best) > 10)
        .map(|(_, &s)| s)
        .fold(f64::MIN, f64::max);
    if spread <= 0.0 || (peak - average) / spread < 4.0 || peak - second < 0.15 * (peak - average) {
        return None;
    }
    let coarse = -RANGE + best as f64 * 0.1;
    // Fine: 10 ms steps around it.
    let fine_mean = speech.iter().map(|&v| f64::from(v)).sum::<f64>() / speech.len() as f64;
    let (fine, _) = (-30..=30)
        .map(|d| {
            let offset = coarse + f64::from(d) * 0.01;
            let score: f64 = speech
                .iter()
                .enumerate()
                .map(|(f, &v)| {
                    (f64::from(v) - fine_mean) * shown(start + f as f64 * 0.01 + 0.005 - offset)
                })
                .sum();
            (offset, score)
        })
        .max_by(|a, b| a.1.total_cmp(&b.1))?;
    Some(fine)
}

/// The speed and offset the windows (their start, their speech) agree on, if they do.
pub fn agree(windows: &[(f64, Vec<f32>)], cues: &[(f64, f64)]) -> Option<Found> {
    // Every window agrees, or nothing changes.
    let needed = windows.len();
    SPEEDS
        .iter()
        .filter_map(|&speed| {
            let offsets: Vec<f64> = windows
                .iter()
                .filter_map(|(start, speech)| window_offset(speech, *start, cues, speed))
                .collect();
            let mut sorted = offsets.clone();
            sorted.sort_by(f64::total_cmp);
            let median = *sorted.get(sorted.len() / 2)?;
            let close: Vec<f64> = offsets
                .into_iter()
                .filter(|o| (o - median).abs() <= AGREE)
                .collect();
            (close.len() >= needed).then(|| {
                let offset = close.iter().sum::<f64>() / close.len() as f64;
                (close.len(), Found { offset, speed })
            })
        })
        // The most windows agreeing; on a tie, the first (the same speed before a change).
        .fold(None, |best: Option<(usize, Found)>, next| match best {
            Some(b) if b.0 >= next.0 => Some(b),
            _ => Some(next),
        })
        .map(|(_, found)| found)
}

/// Where the windows go (start, length): from just before the first line, and near the end of a
/// long film; a short one is read whole.
fn windows_for(cues: &[(f64, f64)]) -> Vec<(f64, f64)> {
    let (first, end) = (cues[0].0, cues[cues.len() - 1].1);
    if end < TWO_FROM {
        return vec![(0.0, end + 5.0)];
    }
    vec![((first - 30.0).max(0.0), FIRST), (end * 0.8, LAST)]
}

/// The audio of `input` (FFmpeg's input string) from `start`, `length` long, as 16 kHz mono samples.
async fn decode(ffmpeg: &Path, input: &str, start: f64, length: f64) -> Result<Vec<i16>> {
    let run = tokio::process::Command::new(ffmpeg)
        .args(["-nostdin", "-hide_banner", "-loglevel", "error"])
        .args(["-ss", &format!("{start:.3}"), "-t", &format!("{length:.3}")])
        .args(["-i", input])
        .args([
            "-map", "0:a:0", "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-",
        ])
        .kill_on_drop(true)
        .output();
    let output = tokio::time::timeout(DECODE_WAIT, run)
        .await
        .context("the audio took too long to read")??;
    if !output.status.success() {
        bail!("audio: {}", String::from_utf8_lossy(&output.stderr).trim());
    }
    Ok(output
        .stdout
        .as_chunks::<2>()
        .0
        .iter()
        .map(|&b| i16::from_le_bytes(b))
        .collect())
}

/// Matches `text`'s cues to the voices of `input` (FFmpeg's input string): `None` when they don't
/// clearly line up anywhere.
pub async fn find(ffmpeg: &Path, input: &str, text: &str) -> Result<Option<Found>> {
    let cues = cues(text);
    if cues.len() < 5 {
        return Ok(None);
    }
    let mut windows = Vec::new();
    for (start, length) in windows_for(&cues) {
        let pcm = decode(ffmpeg, input, start, length).await?;
        windows.push((start, pcm));
    }
    tokio::task::spawn_blocking(move || {
        let windows: Vec<(f64, Vec<f32>)> = windows
            .into_iter()
            .map(|(start, pcm)| (start, speech(&pcm)))
            .collect();
        agree(&windows, &cues)
    })
    .await
    .context("sync")
}

/// Syncs one track (`text`, its cues as the file has them) of `file_id` and stores the result:
/// with nothing lined up, the track is marked so (no offset), not to be tried again by itself.
pub async fn sync_track(
    state: &AppState,
    file_id: i64,
    video: &Path,
    track: &str,
    text: &str,
) -> Result<Timing> {
    let _one = RUNNING.acquire().await.context("sync")?;
    let input = state.shares.input(&video.to_string_lossy());
    let timing = match find(&state.transcoder.ffmpeg, &input, text).await? {
        Some(found) => Timing {
            offset_ms: (found.offset * 1000.0).round() as i64,
            speed: found.speed,
            source: Source::Synced,
        },
        None => Timing {
            offset_ms: 0,
            speed: 1.0,
            source: Source::Unmatched,
        },
    };
    timing::set(&state.db, file_id, track, timing).await?;
    tracing::info!(file_id, track, offset_ms = timing.offset_ms, speed = timing.speed, source = ?timing.source, "subtitles synced to the voices");
    Ok(timing)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Speech (10 ms frames) for a film `length` long, where `cues` (moved by `offset`, scaled by `speed`) say.
    fn spoken(cues: &[(f64, f64)], length: f64, offset: f64, speed: f64) -> Vec<f32> {
        (0..(length * 100.0) as usize)
            .map(|f| {
                let t = f as f64 / 100.0;
                f32::from(u8::from(
                    cues.iter()
                        .any(|&(a, b)| t >= a * speed + offset && t < b * speed + offset),
                ))
            })
            .collect()
    }

    /// Lines of uneven lengths and pauses, as dialogue has.
    fn dialogue(length: f64) -> Vec<(f64, f64)> {
        let mut at = 3.0;
        let mut n = 0u32;
        let mut cues = Vec::new();
        while at < length - 10.0 {
            let long = 1.0 + f64::from(n * 7 % 5) * 0.6;
            cues.push((at, at + long));
            at += long + 0.8 + f64::from(n * 13 % 7) * 0.9;
            n += 1;
        }
        cues
    }

    #[test]
    fn reads_webvtt_and_subrip_times() {
        let text = "1\n00:00:01,500 --> 00:00:03,000\nHi\n\n00:01:02.250 --> 00:01:04.000 align:start\nThere\n";
        assert_eq!(cues(text), vec![(1.5, 3.0), (62.25, 64.0)]);
    }

    #[test]
    fn finds_an_offset() {
        let cues = dialogue(600.0);
        let windows = vec![(0.0, spoken(&cues, 605.0, 2.4, 1.0))];
        let found = agree(&windows, &cues).unwrap();
        assert!((found.offset - 2.4).abs() < 0.05, "{found:?}");
        assert_eq!(found.speed, 1.0);
        // Early instead of late.
        let windows = vec![(0.0, spoken(&cues, 605.0, -7.3, 1.0))];
        assert!((agree(&windows, &cues).unwrap().offset + 7.3).abs() < 0.05);
    }

    #[test]
    fn finds_a_release_at_another_speed() {
        let speed = 25.0 / 23.976;
        let cues = dialogue(2400.0);
        let film = spoken(&cues, 2600.0, 1.2, speed);
        let windows: Vec<(f64, Vec<f32>)> = windows_for(&cues)
            .into_iter()
            .map(|(start, length)| {
                let from = (start * 100.0) as usize;
                (start, film[from..from + (length * 100.0) as usize].to_vec())
            })
            .collect();
        let found = agree(&windows, &cues).unwrap();
        assert_eq!(found.speed, speed);
        assert!((found.offset - 1.2).abs() < 0.05, "{found:?}");
    }

    #[test]
    fn nothing_to_match_changes_nothing() {
        let cues = dialogue(600.0);
        // Speech unrelated to the cues: steady talking.
        let windows = vec![(
            0.0,
            (0..60_500)
                .map(|f| f32::from(u8::from(f % 300 < 200)))
                .collect(),
        )];
        assert_eq!(agree(&windows, &cues), None);
        // Silence.
        assert_eq!(agree(&[(0.0, vec![0.0; 60_500])], &cues), None);
    }

    #[test]
    fn speech_is_the_loud_part_with_its_short_pauses() {
        // 1 s loud, 0.2 s quiet, 1 s loud, 1 s quiet (with a little noise).
        let mut pcm = Vec::new();
        for (seconds, level) in [(1.0, 8000i16), (0.2, 30), (1.0, 8000), (1.0, 30)] {
            pcm.extend(
                (0..(seconds * RATE as f64) as usize)
                    .map(|i| if i % 2 == 0 { level } else { -level }),
            );
        }
        let speech = speech(&pcm);
        assert!(
            speech[..220].iter().all(|&s| s == 1.0),
            "the short pause is speech"
        );
        assert!(speech[230..].iter().all(|&s| s == 0.0));
    }
}
