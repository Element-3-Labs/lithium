//! Sonic analysis: a background job listens to every song and keeps its sound as a vector (an
//! audio model, EfficientAT mn10 trained on AudioSet, MIT licence, run on the CPU through
//! tract). Songs whose vectors are close sound alike: similar songs and artists, radios by sound
//! (`MixRules::sound`), and a path from one song to another.
//!
//! Three 10-second excerpts of a song (at a quarter, half and three quarters) are decoded by
//! FFmpeg to 32 kHz mono and averaged. Vectors are unit length, stored as 8-bit, and searched in
//! memory ([`Index`]) by brute force: 1 KB a song, 20 MB for 20,000 songs.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};
use std::time::Duration;

use anyhow::{Context, Result, bail};
use sha2::{Digest, Sha256};
use tokio::sync::Notify;
use tracing::{info, warn};
use tract_onnx::prelude::*;

use crate::AppState;
use crate::analysis::{busy, show_waiting, wait_for_playback};

/// The vector's size (the model's last layer).
pub const DIM: usize = 960;
/// What the model hears: 10 s of 32 kHz mono.
const RATE: usize = 32_000;
const WINDOW: usize = RATE * 10;
/// The model, as stored in the data folder and in the `track_sounds.model` column.
const MODEL: &str = "efficientat-mn10-v1";
pub const MODEL_URL: &str = "https://github.com/Element-3-Labs/lithium/releases/download/sonic-model-v1/efficientat-mn10-v1.onnx";
const MODEL_SHA256: &str = "c5b78605fd450c0ace3c9956f64ab7112db877a716831e098e1215ded9bb6a96";
/// A model file elsewhere (tests, offline installs): `LITHIUM_SONIC_MODEL`.
const MODEL_ENV: &str = "LITHIUM_SONIC_MODEL";

pub(crate) const JOB: &str = "sonic";
const NAME: &str = "Listening to songs";
const PAUSE: &[crate::jobs::Control] = &[crate::jobs::Control::Pause];
const DECODE_TIMEOUT: Duration = Duration::from_secs(120);

type Plan = TypedRunnableModel;

/// The job's wake-up, its model once loaded, and the search index.
#[derive(Default)]
pub struct Sonic {
    pub wake: Notify,
    model: tokio::sync::OnceCell<Arc<Plan>>,
    index: RwLock<Option<Arc<Index>>>,
    /// Why the model isn't there (shown on the Jobs page).
    problem: Mutex<Option<String>>,
}

impl Sonic {
    /// Forgets the index: the next search reads the vectors again.
    pub(crate) fn changed(&self) {
        *self.index.write().unwrap_or_else(|e| e.into_inner()) = None;
    }
}

/// Runs the job at startup and whenever it's woken (after a library scan).
pub fn spawn(state: AppState) {
    tokio::spawn(async move {
        loop {
            let Some(done) = state.jobs.while_on(JOB, pass(&state)).await else {
                continue;
            };
            if let Err(e) = done {
                warn!(error = format!("{e:#}"), "sonic analysis stopped");
                *state
                    .sonic
                    .problem
                    .lock()
                    .unwrap_or_else(|e| e.into_inner()) = Some(format!("{e:#}"));
            }
            state.sonic.wake.notified().await;
        }
    });
}

/// Songs without a vector for their newest file and this model.
const TO_ANALYZE: &str = "FROM items i
     JOIN media_files f ON f.id = (SELECT g.id FROM media_files g WHERE g.item_id = i.id ORDER BY g.id DESC LIMIT 1)
     LEFT JOIN track_sounds s ON s.item_id = i.id
     WHERE i.kind = 'track' AND (s.item_id IS NULL OR s.file_id != f.id OR s.model != ?1)";

/// Analyzes every song not analyzed yet, newest first (public for the tests).
pub async fn pass(state: &AppState) -> Result<()> {
    loop {
        let left: i64 =
            sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT count(*) {TO_ANALYZE}")))
                .bind(MODEL)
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
        let model = match model(state).await {
            Ok(model) => model,
            Err(e) => {
                state.jobs.finish(JOB, "the audio model isn’t available");
                return Err(e);
            }
        };
        let Some((item_id, file_id, path, duration)) = sqlx::query_as::<_, (i64, i64, String, Option<f64>)>(sqlx::AssertSqlSafe(format!(
            "SELECT i.id, f.id, f.path, CAST(json_extract(f.probe, '$.duration') AS REAL) {TO_ANALYZE} ORDER BY f.id DESC LIMIT 1"
        )))
        .bind(MODEL)
        .fetch_optional(&state.db)
        .await?
        else {
            state.jobs.finish(JOB, "done");
            return Ok(());
        };
        wait_for_playback(state, JOB, NAME, PAUSE, left).await;
        let input = PathBuf::from(state.shares.input(&path));
        let (vector, error) = match listen(&state.transcoder.ffmpeg, &input, duration, &model).await
        {
            Ok(v) => (Some(quantize(&v)), None),
            Err(e) => {
                warn!(file_id, path, error = format!("{e:#}"), "song not analyzed");
                (None, Some(format!("{e:#}")))
            }
        };
        sqlx::query(
            "INSERT INTO track_sounds (item_id, file_id, model, vector, error, analyzed_at) VALUES (?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT (item_id) DO UPDATE SET file_id = excluded.file_id, model = excluded.model, vector = excluded.vector,
                 error = excluded.error, analyzed_at = excluded.analyzed_at",
        )
        .bind(item_id)
        .bind(file_id)
        .bind(MODEL)
        .bind(vector)
        .bind(error)
        .execute(&state.db)
        .await?;
        state.sonic.changed();
    }
}

/// The model, loaded once: from `LITHIUM_SONIC_MODEL`, else the data folder, downloaded there
/// (and checked) the first time.
async fn model(state: &AppState) -> Result<Arc<Plan>> {
    state
        .sonic
        .model
        .get_or_try_init(|| async {
            let path = match std::env::var_os(MODEL_ENV) {
                Some(path) => PathBuf::from(path),
                None => download(state).await?,
            };
            let plan = tokio::task::spawn_blocking(move || load(&path)).await??;
            *state
                .sonic
                .problem
                .lock()
                .unwrap_or_else(|e| e.into_inner()) = None;
            Ok(plan)
        })
        .await
        .cloned()
}

/// The model file in the data folder, downloaded and checked when missing.
async fn download(state: &AppState) -> Result<PathBuf> {
    let dir = state.data_dir.join("models");
    let path = dir.join(format!("{MODEL}.onnx"));
    if tokio::fs::try_exists(&path).await.unwrap_or(false) {
        return Ok(path);
    }
    let url = &state.metadata.http.urls.sonic_model;
    info!(url, "downloading the sonic analysis model");
    let bytes = state
        .metadata
        .http
        .client
        .get(url)
        .timeout(Duration::from_secs(600))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .context("cannot download the audio model")?
        .bytes()
        .await
        .context("cannot download the audio model")?;
    let sum: String = Sha256::digest(&bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    if sum != MODEL_SHA256 {
        bail!("the downloaded audio model isn’t the expected one (sha256 {sum})");
    }
    tokio::fs::create_dir_all(&dir).await?;
    let part = path.with_extension("part");
    tokio::fs::write(&part, &bytes).await?;
    tokio::fs::rename(&part, &path).await?;
    Ok(path)
}

fn load(path: &Path) -> Result<Arc<Plan>> {
    tract_onnx::onnx()
        .model_for_path(path)
        .with_context(|| format!("cannot read the audio model {}", path.display()))?
        .with_input_fact(0, f32::fact([1, WINDOW]).into())?
        .into_optimized()?
        .into_runnable()
}

/// The sound of a song: its excerpts' vectors, averaged, unit length.
async fn listen(
    ffmpeg: &Path,
    input: &Path,
    duration: Option<f64>,
    model: &Arc<Plan>,
) -> Result<Vec<f32>> {
    let mut sum = vec![0f32; DIM];
    for start in excerpts(duration.unwrap_or(0.0)) {
        let samples = decode(ffmpeg, input, start).await?;
        if samples.is_empty() {
            continue;
        }
        let model = model.clone();
        let v = tokio::task::spawn_blocking(move || embed(&model, samples)).await??;
        sum.iter_mut().zip(v).for_each(|(s, x)| *s += x);
    }
    normalized(sum).context("no sound in the file")
}

/// Where the 10-second excerpts start (seconds): a quarter, half and three quarters in; a short
/// song, one from its middle.
fn excerpts(duration: f64) -> Vec<f64> {
    if duration < 40.0 {
        return vec![(duration / 2.0 - 5.0).max(0.0)];
    }
    [0.25, 0.5, 0.75]
        .iter()
        .map(|at| duration * at - 5.0)
        .collect()
}

/// 10 s of the file's first audio stream from `start`, as 32 kHz mono samples.
async fn decode(ffmpeg: &Path, input: &Path, start: f64) -> Result<Vec<f32>> {
    let run = tokio::process::Command::new(ffmpeg)
        .args([
            "-nostdin",
            "-hide_banner",
            "-loglevel",
            "error",
            "-ss",
            &format!("{start:.2}"),
            "-t",
            "10",
            "-i",
        ])
        .arg(input)
        .args([
            "-map", "0:a:0", "-ac", "1", "-ar", "32000", "-f", "f32le", "-",
        ])
        .kill_on_drop(true)
        .output();
    let output = tokio::time::timeout(DECODE_TIMEOUT, run)
        .await
        .context("decoding took over 2 minutes")?
        .with_context(|| format!("cannot run {}", ffmpeg.display()))?;
    if !output.status.success() {
        let log = String::from_utf8_lossy(&output.stderr);
        bail!("ffmpeg failed: {}", log.lines().last().unwrap_or_default());
    }
    Ok(output
        .stdout
        .as_chunks::<4>()
        .0
        .iter()
        .map(|b| f32::from_le_bytes(*b))
        .collect())
}

/// The model's vector for up to 10 s of samples (padded with silence).
fn embed(model: &Arc<Plan>, mut samples: Vec<f32>) -> Result<Vec<f32>> {
    samples.resize(WINDOW, 0.0);
    let input: Tensor = tract_ndarray::Array2::from_shape_vec((1, WINDOW), samples)?.into();
    let output = model.run(tvec!(input.into()))?;
    let v: Vec<f32> = output[0]
        .to_plain_array_view::<f32>()?
        .iter()
        .copied()
        .collect();
    if v.len() != DIM {
        bail!("the audio model gave {} values, not {DIM}", v.len());
    }
    Ok(v)
}

/// `v` scaled to unit length; none when it's all zeros (or not numbers).
fn normalized(mut v: Vec<f32>) -> Option<Vec<f32>> {
    let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt();
    if !norm.is_finite() || norm == 0.0 {
        return None;
    }
    v.iter_mut().for_each(|x| *x /= norm);
    Some(v)
}

/// 8-bit, scaled to its largest value.
fn quantize(v: &[f32]) -> Vec<u8> {
    let max = v
        .iter()
        .fold(0f32, |m, x| m.max(x.abs()))
        .max(f32::MIN_POSITIVE);
    v.iter()
        .map(|x| ((x / max * 127.0).round() as i8) as u8)
        .collect()
}

/// Every song's sound, in memory.
pub struct Index {
    ids: Vec<i64>,
    artists: Vec<Option<i64>>,
    /// `DIM` values a song, 8-bit.
    data: Vec<i8>,
    /// Each song's 1 / length (its 8-bit values aren't unit length).
    inverse: Vec<f32>,
}

/// The index, read from the database when something changed.
pub async fn index(state: &AppState) -> Result<Arc<Index>> {
    if let Some(index) = state
        .sonic
        .index
        .read()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
    {
        return Ok(index);
    }
    let rows: Vec<(i64, Option<i64>, Vec<u8>)> = sqlx::query_as(
        "SELECT s.item_id, al.parent_id, s.vector FROM track_sounds s
         JOIN items i ON i.id = s.item_id LEFT JOIN items al ON al.id = i.parent_id AND al.kind = 'album'
         WHERE s.vector IS NOT NULL AND s.model = ? ORDER BY s.item_id",
    )
    .bind(MODEL)
    .fetch_all(&state.db)
    .await?;
    let index = Arc::new(Index::new(rows));
    *state.sonic.index.write().unwrap_or_else(|e| e.into_inner()) = Some(index.clone());
    Ok(index)
}

impl Index {
    pub fn new(rows: Vec<(i64, Option<i64>, Vec<u8>)>) -> Self {
        let mut index = Index {
            ids: Vec::new(),
            artists: Vec::new(),
            data: Vec::new(),
            inverse: Vec::new(),
        };
        for (id, artist, vector) in rows {
            if vector.len() != DIM {
                continue;
            }
            let norm = vector
                .iter()
                .map(|b| (*b as i8 as f32).powi(2))
                .sum::<f32>()
                .sqrt();
            if norm == 0.0 {
                continue;
            }
            index.ids.push(id);
            index.artists.push(artist);
            index.data.extend(vector.iter().map(|b| *b as i8));
            index.inverse.push(1.0 / norm);
        }
        index
    }

    pub fn len(&self) -> usize {
        self.ids.len()
    }

    pub fn is_empty(&self) -> bool {
        self.ids.is_empty()
    }

    fn row(&self, i: usize) -> impl Iterator<Item = f32> + '_ {
        let inverse = self.inverse[i];
        self.data[i * DIM..(i + 1) * DIM]
            .iter()
            .map(move |x| *x as f32 * inverse)
    }

    fn position(&self, id: i64) -> Option<usize> {
        self.ids.binary_search(&id).ok()
    }

    /// How alike song `i` sounds to the unit vector `target` (−1 to 1).
    fn score(&self, i: usize, target: &[f32]) -> f32 {
        self.row(i).zip(target).map(|(a, b)| a * b).sum()
    }

    /// Whether song `id` has a vector.
    pub fn has(&self, id: i64) -> bool {
        self.position(id).is_some()
    }

    /// The mean sound of songs `ids` (those with a vector), unit length.
    pub fn centroid(&self, ids: &[i64]) -> Option<Vec<f32>> {
        let mut sum = vec![0f32; DIM];
        let mut any = false;
        for i in ids.iter().filter_map(|id| self.position(*id)) {
            sum.iter_mut().zip(self.row(i)).for_each(|(s, x)| *s += x);
            any = true;
        }
        if any { normalized(sum) } else { None }
    }

    /// `target` and `other`, mixed: `weight` of `other` (0 to 1), unit length.
    pub fn blend(target: &[f32], other: &[f32], weight: f32) -> Option<Vec<f32>> {
        normalized(
            target
                .iter()
                .zip(other)
                .map(|(a, b)| a * (1.0 - weight) + b * weight)
                .collect(),
        )
    }

    /// The `n` songs closest to `target` that `keep` lets through, closest first.
    pub fn nearest(
        &self,
        target: &[f32],
        n: usize,
        keep: impl Fn(i64, Option<i64>) -> bool,
    ) -> Vec<(i64, f32)> {
        let mut scored: Vec<(i64, f32)> = (0..self.ids.len())
            .filter(|i| keep(self.ids[*i], self.artists[*i]))
            .map(|i| (self.ids[i], self.score(i, target)))
            .collect();
        let n = n.min(scored.len());
        if n == 0 {
            return Vec::new();
        }
        scored.select_nth_unstable_by(n - 1, |a, b| b.1.total_cmp(&a.1));
        scored.truncate(n);
        scored.sort_by(|a, b| b.1.total_cmp(&a.1));
        scored
    }

    /// `candidates` ordered by how alike they sound to `target`, those without a vector left out.
    pub fn rank(&self, target: &[f32], candidates: &[i64]) -> Vec<(i64, f32)> {
        let mut scored: Vec<(i64, f32)> = candidates
            .iter()
            .filter_map(|id| self.position(*id).map(|i| (*id, self.score(i, target))))
            .collect();
        scored.sort_by(|a, b| b.1.total_cmp(&a.1));
        scored
    }

    /// The artists closest to `target` by their songs' mean sound (at least 2 songs analyzed),
    /// closest first, without `except`.
    pub fn artists(&self, target: &[f32], n: usize, except: Option<i64>) -> Vec<(i64, f32)> {
        let mut sums: std::collections::HashMap<i64, (Vec<f32>, usize)> =
            std::collections::HashMap::new();
        for i in 0..self.ids.len() {
            let Some(artist) = self.artists[i].filter(|a| Some(*a) != except) else {
                continue;
            };
            let entry = sums.entry(artist).or_insert_with(|| (vec![0f32; DIM], 0));
            entry
                .0
                .iter_mut()
                .zip(self.row(i))
                .for_each(|(s, x)| *s += x);
            entry.1 += 1;
        }
        let mut scored: Vec<(i64, f32)> = sums
            .into_iter()
            .filter(|(_, (_, count))| *count >= 2)
            .filter_map(|(artist, (sum, _))| {
                normalized(sum).map(|v| (artist, v.iter().zip(target).map(|(a, b)| a * b).sum()))
            })
            .collect();
        scored.sort_by(|a, b| b.1.total_cmp(&a.1));
        scored.truncate(n);
        scored
    }

    /// A path of `steps` songs from `from` to `to` (both included), each step a little closer to
    /// `to`'s sound, none twice; songs `keep` refuses are passed by. None when either end has no vector.
    pub fn path(
        &self,
        from: i64,
        to: i64,
        steps: usize,
        keep: impl Fn(i64, Option<i64>) -> bool,
    ) -> Option<Vec<i64>> {
        let a = self.centroid(&[from])?;
        let b = self.centroid(&[to])?;
        let mut path = vec![from];
        for k in 1..steps.saturating_sub(1) {
            let t = k as f32 / (steps - 1) as f32;
            let Some(target) = Self::blend(&a, &b, t) else {
                continue;
            };
            let used = path.clone();
            if let Some((id, _)) = self
                .nearest(&target, 1, |id, artist| {
                    id != to && !used.contains(&id) && keep(id, artist)
                })
                .first()
            {
                path.push(*id);
            }
        }
        path.push(to);
        Some(path)
    }
}

/// The songs of an artist, an album or a song (itself), as ids.
pub async fn songs_of(state: &AppState, item: i64) -> Result<Vec<i64>> {
    Ok(sqlx::query_scalar(
        "SELECT id FROM items WHERE id = ?1 AND kind = 'track'
         UNION SELECT id FROM items WHERE parent_id = ?1 AND kind = 'track'
         UNION SELECT t.id FROM items t JOIN items al ON al.id = t.parent_id WHERE al.parent_id = ?1 AND t.kind = 'track'",
    )
    .bind(item)
    .fetch_all(&state.db)
    .await?)
}

/// How far the analysis is: songs analyzed, songs in all, and why the model is missing.
pub async fn progress(state: &AppState) -> Result<(i64, i64, Option<String>)> {
    let (done, total): (i64, i64) = sqlx::query_as(
        "SELECT (SELECT count(*) FROM track_sounds WHERE vector IS NOT NULL AND model = ?), (SELECT count(*) FROM items i WHERE kind = 'track' AND (EXISTS (SELECT 1 FROM media_files f WHERE f.item_id = i.id) OR EXISTS (SELECT 1 FROM track_sounds s WHERE s.item_id = i.id)))",
    )
    .bind(MODEL)
    .fetch_one(&state.db)
    .await?;
    let problem = state
        .sonic
        .problem
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    Ok((done, total, problem))
}

/// Puts a vector in for song `item_id` (tests, without the model).
pub async fn store(state: &AppState, item_id: i64, vector: &[f32]) -> Result<()> {
    let file_id: i64 =
        sqlx::query_scalar("SELECT coalesce(max(id), 0) FROM media_files WHERE item_id = ?")
            .bind(item_id)
            .fetch_one(&state.db)
            .await?;
    let v = normalized(vector.to_vec()).context("an empty vector")?;
    sqlx::query(
        "INSERT OR REPLACE INTO track_sounds (item_id, file_id, model, vector, analyzed_at) VALUES (?, ?, ?, ?, datetime('now'))",
    )
    .bind(item_id)
    .bind(file_id)
    .bind(MODEL)
    .bind(quantize(&v))
    .execute(&state.db)
    .await?;
    state.sonic.changed();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The model gives in tract what it gave in PyTorch, for the probe the export saved beside it
    /// (`probe_in.npy`, `probe_out.npy`). Runs only with `LITHIUM_SONIC_MODEL` set.
    #[test]
    fn the_model_runs_as_exported() {
        let Ok(path) = std::env::var(MODEL_ENV) else {
            return;
        };
        let path = PathBuf::from(path);
        // A .npy (version 1) of little-endian f32: its header's length, then the header, then the values.
        let npy = |name: &str| -> Vec<f32> {
            let bytes = std::fs::read(path.with_file_name(name)).unwrap();
            let start = 10 + u16::from_le_bytes([bytes[8], bytes[9]]) as usize;
            bytes[start..]
                .as_chunks::<4>()
                .0
                .iter()
                .map(|b| f32::from_le_bytes(*b))
                .collect()
        };
        let model = load(&path).unwrap();
        let got = normalized(embed(&model, npy("probe_in.npy")).unwrap()).unwrap();
        let want = normalized(npy("probe_out.npy")).unwrap();
        let cosine: f32 = got.iter().zip(&want).map(|(a, b)| a * b).sum();
        assert!(cosine > 0.999, "cosine {cosine}");
    }

    fn axis(i: usize, j: usize, mix: f32) -> Vec<u8> {
        let mut v = vec![0f32; DIM];
        v[i] = 1.0 - mix;
        v[j] = mix;
        quantize(&normalized(v).unwrap())
    }

    fn index() -> Index {
        // Songs 1 to 5 go from axis 0 to axis 1; song 6 is elsewhere.
        Index::new(vec![
            (1, Some(10), axis(0, 1, 0.0)),
            (2, Some(10), axis(0, 1, 0.25)),
            (3, Some(20), axis(0, 1, 0.5)),
            (4, Some(20), axis(0, 1, 0.75)),
            (5, Some(30), axis(0, 1, 1.0)),
            (6, Some(30), axis(2, 3, 0.5)),
            (7, None, vec![1; 3]),
        ])
    }

    #[test]
    fn quantized_vectors_keep_their_direction() {
        let index = index();
        assert_eq!(index.len(), 6, "a vector of the wrong size is left out");
        let one = index.centroid(&[1]).unwrap();
        assert!((index.score(0, &one) - 1.0).abs() < 1e-3);
        assert!(index.score(5, &one).abs() < 1e-3);
    }

    #[test]
    fn nearest_songs_come_closest_first() {
        let index = index();
        let target = index.centroid(&[2]).unwrap();
        let near: Vec<i64> = index
            .nearest(&target, 3, |id, _| id != 2)
            .iter()
            .map(|(id, _)| *id)
            .collect();
        assert_eq!(near, [1, 3, 4]);
        let ranked: Vec<i64> = index
            .rank(&target, &[6, 5, 3, 99])
            .iter()
            .map(|(id, _)| *id)
            .collect();
        assert_eq!(ranked, [3, 5, 6]);
    }

    #[test]
    fn a_path_moves_from_one_sound_to_the_other() {
        let index = index();
        assert_eq!(index.path(1, 5, 5, |_, _| true), Some(vec![1, 2, 3, 4, 5]));
        // Songs refused are passed by; an end without a vector has no path.
        let around = index.path(1, 5, 5, |id, _| id != 3).unwrap();
        assert!(!around.contains(&3) && around.first() == Some(&1) && around.last() == Some(&5));
        assert_eq!(index.path(1, 99, 5, |_, _| true), None);
    }

    #[test]
    fn artists_sound_alike_by_their_songs() {
        let index = index();
        let target = index.centroid(&[1, 2]).unwrap();
        let artists: Vec<i64> = index
            .artists(&target, 5, Some(10))
            .iter()
            .map(|(a, _)| *a)
            .collect();
        assert_eq!(artists, [20, 30]);
    }

    #[test]
    fn excerpts_cover_the_song() {
        assert_eq!(excerpts(20.0), vec![5.0]);
        assert_eq!(excerpts(4.0), vec![0.0]);
        assert_eq!(excerpts(200.0), vec![45.0, 95.0, 145.0]);
    }
}
