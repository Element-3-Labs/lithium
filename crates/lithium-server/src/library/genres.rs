//! Music genres from the files' own tags (ID3 and the like): read in the background for tracks
//! waiting with `genre_pending` (every track once, then each new one). An album without genres
//! takes its tracks' most common ones. The equalizer's rules by music style match these.

use std::path::PathBuf;

use tracing::warn;

use crate::AppState;
use crate::share;

/// Tracks read per round.
const BATCH: i64 = 50;
/// Genres an album takes from its tracks, most common first.
const ALBUM_GENRES: usize = 5;

static WAKE: tokio::sync::Notify = tokio::sync::Notify::const_new();

/// Wakes the worker: new tracks may be waiting.
pub fn request() {
    WAKE.notify_one();
}

pub fn spawn(state: AppState) {
    let mut events = state.events.subscribe();
    tokio::spawn(async move {
        loop {
            match events.recv().await {
                Ok(message) => {
                    if let Ok(event) = serde_json::from_str::<serde_json::Value>(&message)
                        && event["type"] == "library.scan"
                        && event["data"]["state"] == "finished"
                    {
                        request();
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
                warn!(error = format!("{e:#}"), "genres not read");
            }
            WAKE.notified().await;
        }
    });
}

/// A genre tag as a list: "Rock; Pop", "Rock/Pop" and "Rock, Pop" are two genres.
pub fn split(tag: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for genre in tag
        .split([';', '/', ',', '\0'])
        .map(str::trim)
        .filter(|g| !g.is_empty())
    {
        if !out.iter().any(|g| g.eq_ignore_ascii_case(genre)) {
            out.push(genre.to_owned());
        }
    }
    out
}

fn read_genre(fs: &share::Blocking, path: &std::path::Path) -> Vec<String> {
    use lofty::prelude::{Accessor, TaggedFileExt};
    let Ok(file) = fs.open(path).and_then(|reader| {
        lofty::probe::Probe::new(std::io::BufReader::new(reader))
            .guess_file_type()
            .map_err(std::io::Error::other)?
            .read()
            .map_err(std::io::Error::other)
    }) else {
        return Vec::new();
    };
    file.primary_tag()
        .or_else(|| file.first_tag())
        .and_then(|tag| tag.genre().map(|g| split(&g)))
        .unwrap_or_default()
}

/// Reads the genre of every waiting track. Resumable: each track is cleared once read (a file
/// that can't be read counts as read, without genre).
pub async fn pass(state: &AppState) -> anyhow::Result<()> {
    loop {
        let batch: Vec<(i64, Option<i64>, Option<String>)> = sqlx::query_as(
            "SELECT i.id, i.parent_id, (SELECT f.path FROM media_files f WHERE f.item_id = i.id LIMIT 1)
               FROM items i WHERE i.genre_pending != 0 ORDER BY i.id LIMIT ?",
        )
        .bind(BATCH)
        .fetch_all(&state.db)
        .await?;
        if batch.is_empty() {
            return Ok(());
        }
        let fs = share::Blocking::new(&state.shares);
        let paths: Vec<Option<PathBuf>> = batch
            .iter()
            .map(|(_, _, p)| p.as_ref().map(PathBuf::from))
            .collect();
        let genres = tokio::task::spawn_blocking(move || {
            paths
                .iter()
                .map(|p| p.as_ref().map(|p| read_genre(&fs, p)).unwrap_or_default())
                .collect::<Vec<_>>()
        })
        .await?;
        let mut albums = Vec::new();
        for ((id, album, _), genres) in batch.iter().zip(genres) {
            sqlx::query("UPDATE items SET genres = ?, genre_pending = 0 WHERE id = ?")
                .bind(serde_json::to_string(&genres)?)
                .bind(id)
                .execute(&state.db)
                .await?;
            if let Some(album) = album
                && !genres.is_empty()
                && !albums.contains(album)
            {
                albums.push(*album);
            }
        }
        for album in albums {
            fill_album(state, album).await?;
        }
    }
}

/// An album without genres of its own takes its tracks' most common ones.
async fn fill_album(state: &AppState, album: i64) -> anyhow::Result<()> {
    let tracks: Vec<String> = sqlx::query_scalar(
        "SELECT genres FROM items WHERE parent_id = ? AND kind = 'track' AND genres != '[]'
           AND EXISTS (SELECT 1 FROM items a WHERE a.id = ? AND a.genres = '[]')",
    )
    .bind(album)
    .bind(album)
    .fetch_all(&state.db)
    .await?;
    if tracks.is_empty() {
        return Ok(());
    }
    let mut counts: Vec<(String, usize)> = Vec::new();
    for genres in tracks {
        for genre in serde_json::from_str::<Vec<String>>(&genres).unwrap_or_default() {
            match counts
                .iter_mut()
                .find(|(g, _)| g.eq_ignore_ascii_case(&genre))
            {
                Some((_, n)) => *n += 1,
                None => counts.push((genre, 1)),
            }
        }
    }
    // Most common first; ties keep the order they came in.
    counts.sort_by_key(|a| std::cmp::Reverse(a.1));
    let top: Vec<String> = counts
        .into_iter()
        .take(ALBUM_GENRES)
        .map(|(g, _)| g)
        .collect();
    sqlx::query("UPDATE items SET genres = ? WHERE id = ? AND genres = '[]'")
        .bind(serde_json::to_string(&top)?)
        .bind(album)
        .execute(&state.db)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::split;

    #[test]
    fn a_tag_names_one_genre_or_several() {
        assert_eq!(split("Rock"), ["Rock"]);
        assert_eq!(
            split("Rock; Pop/Electronic, rock"),
            ["Rock", "Pop", "Electronic"]
        );
        assert!(split(" ; ").is_empty());
    }
}
