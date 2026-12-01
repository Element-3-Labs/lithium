//! Streams are a cache: downloads started to play a streaming library's title are removed with
//! their data once nobody plays them and their seeding rules are met — after some idle days, or
//! when the cache grows past its size, least recently played first.

use std::collections::HashSet;
use std::time::Duration;

use anyhow::Result;
use tracing::{info, warn};

use crate::AppState;

/// How often the cache is cleaned.
const EVERY: Duration = Duration::from_secs(3600);

/// Cleans the stream cache every hour.
pub fn spawn(state: AppState) {
    tokio::spawn(async move {
        let mut every = tokio::time::interval(EVERY);
        loop {
            every.tick().await;
            match clean(&state).await {
                Ok(0) => {}
                Ok(removed) => info!(removed, "streams removed from the cache"),
                Err(e) => warn!(error = format!("{e:#}"), "stream cache not cleaned"),
            }
        }
    });
}

/// Removes idle streams and those beyond the cache size; returns how many were removed. A stream
/// that is playing, or still seeding for its rules, stays.
pub async fn clean(state: &AppState) -> Result<usize> {
    let settings = super::torrents::settings(&state.db, &state.data_dir).await?;
    // Playback sessions of downloads carry the download's id, negated.
    let playing: HashSet<i64> = state
        .transcoder
        .active()
        .into_iter()
        .filter(|s| s.file_id < 0)
        .map(|s| -s.file_id)
        .collect();
    let streams: Vec<(i64, f64)> = sqlx::query_as(
        "SELECT id, julianday('now') - julianday(coalesce(last_played_at, added_at)) FROM downloads
         WHERE purpose = 'stream' ORDER BY coalesce(last_played_at, added_at)",
    )
    .fetch_all(&state.db)
    .await?;
    let downloads = state.torrents.list().await?;
    let sizes: std::collections::HashMap<i64, (i64, String)> = downloads
        .into_iter()
        .map(|d| (d.id, (d.downloaded, d.state)))
        .collect();
    let streams: Vec<Stream> = streams
        .into_iter()
        .map(|(id, idle_days)| {
            let (bytes, state) = sizes.get(&id).cloned().unwrap_or_default();
            Stream {
                id,
                idle_days,
                bytes,
                keep: playing.contains(&id) || state == "seeding",
            }
        })
        .collect();
    let cap = settings.stream_cache_gb.saturating_mul(1 << 30);
    let mut removed = 0;
    for id in to_remove(&streams, settings.stream_cache_days as f64, cap) {
        if state.torrents.remove(id, true).await? {
            removed += 1;
        }
    }
    Ok(removed)
}

/// A stream download, as the cache sees it.
#[derive(Debug, Clone, Copy)]
struct Stream {
    id: i64,
    /// Days since it was last played (or added).
    idle_days: f64,
    /// Bytes downloaded.
    bytes: i64,
    /// Playing, or still seeding for its rules: never removed.
    keep: bool,
}

/// Which streams go (`streams` oldest first): the idle ones, then more until the rest fit `cap`.
fn to_remove(streams: &[Stream], days: f64, cap: i64) -> Vec<i64> {
    let mut total: i64 = streams.iter().map(|s| s.bytes).sum();
    let mut out = Vec::new();
    for stream in streams.iter().filter(|s| !s.keep) {
        if stream.idle_days >= days || total > cap {
            total -= stream.bytes;
            out.push(stream.id);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stream(id: i64, idle_days: f64, gb: i64, keep: bool) -> Stream {
        Stream {
            id,
            idle_days,
            bytes: gb << 30,
            keep,
        }
    }

    #[test]
    fn idle_streams_go_then_the_oldest_until_the_cache_fits() {
        // Oldest first.
        let streams = [
            stream(1, 9.0, 10, false),
            stream(2, 5.0, 10, true),
            stream(3, 2.0, 20, false),
            stream(4, 1.0, 20, false),
            stream(5, 0.1, 10, false),
        ];
        // 70 GB in all: under a 70 GB cache only the idle one goes; the kept one stays though idle.
        assert_eq!(to_remove(&streams, 3.0, 70 << 30), [1]);
        // A 30 GB cache: the oldest that may go, until it fits.
        assert_eq!(to_remove(&streams, 3.0, 30 << 30), [1, 3, 4]);
        // Never the ones kept, even when they alone are over.
        assert_eq!(
            to_remove(&[stream(1, 99.0, 99, true)], 3.0, 1 << 30),
            Vec::<i64>::new()
        );
    }
}
