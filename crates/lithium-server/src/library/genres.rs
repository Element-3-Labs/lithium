//! Genres for all music, in the background:
//! - each track's genre tag (ID3 and the like), read once, then for each new track (`genre_pending`);
//!   played and upcoming tracks first (`read_now`);
//! - MusicBrainz's genres for matched artists and albums, from a full lookup (`mb_genres_pending`):
//!   its search results carry none;
//! - an album without genres takes its tracks' most common ones, an artist its albums'.
//!
//! Tracks and albums without genres of their own inherit them when read (`api::items`).
//! Libraries count what's pending (their spinner) and hear `genres.progress` as it goes.

use std::path::PathBuf;

use tracing::warn;

use crate::AppState;
use crate::share;

/// Tracks read per round.
const BATCH: i64 = 50;
/// Files read at once (over a share, mostly waiting on the network).
const PARALLEL: usize = 6;
/// MusicBrainz lookups per round (one a second): the tags go on meanwhile.
const LOOKUPS: i64 = 10;
/// Genres an album takes from its tracks, or an artist from its albums, most common first.
const INHERITED: usize = 5;

static WAKE: tokio::sync::Notify = tokio::sync::Notify::const_new();

/// Its job on the Jobs page.
const JOB: &str = "genres";

/// Wakes the worker: new tracks or matches may be waiting.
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
                        && ((event["type"] == "library.scan"
                            && event["data"]["state"] == "finished")
                            || event["type"] == "metadata.updated")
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

/// Reads the genre tag of `tracks` (id, album, library, path), several files at once; each is
/// cleared once read (a file that can't be read counts as read, without genre).
async fn read_tracks(
    state: &AppState,
    tracks: Vec<(i64, Option<i64>, i64, Option<String>)>,
) -> anyhow::Result<Vec<i64>> {
    let fs = share::Blocking::new(&state.shares);
    let paths: Vec<Option<PathBuf>> = tracks
        .iter()
        .map(|t| t.3.as_ref().map(PathBuf::from))
        .collect();
    let mut read: Vec<Vec<String>> = Vec::with_capacity(paths.len());
    // A few at a time: each waits on the network more than on the CPU.
    for group in paths.chunks(PARALLEL) {
        let reads: Vec<_> = group
            .iter()
            .cloned()
            .map(|path| {
                let fs = fs.clone();
                tokio::task::spawn_blocking(move || {
                    path.map(|p| read_genre(&fs, &p)).unwrap_or_default()
                })
            })
            .collect();
        for genres in reads {
            read.push(genres.await.unwrap_or_default());
        }
    }
    let mut albums = Vec::new();
    let mut libraries = Vec::new();
    for ((id, album, library, _), genres) in tracks.iter().zip(read) {
        // Pending only: a track another pass read meanwhile isn't written twice.
        sqlx::query(
            "UPDATE items SET genres = CASE WHEN instr(locked, '\"genres\"') > 0 THEN genres ELSE ? END, genre_pending = 0
             WHERE id = ? AND genre_pending != 0",
        )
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
        if !libraries.contains(library) {
            libraries.push(*library);
        }
    }
    for album in albums {
        fill_from_children(state, album, "track").await?;
    }
    Ok(libraries)
}

/// MusicBrainz's genres (else its most voted tags) for a few matched artists and albums still
/// without genres; an item that has some meanwhile (its tracks' tags) keeps them.
async fn look_up(state: &AppState) -> anyhow::Result<Vec<i64>> {
    let pending: Vec<(i64, String, i64, Option<String>)> = sqlx::query_as(
        "SELECT id, kind, library_id, json_extract(external_ids, '$.musicbrainz')
           FROM items WHERE mb_genres_pending != 0 ORDER BY kind = 'album', id LIMIT ?",
    )
    .bind(LOOKUPS)
    .fetch_all(&state.db)
    .await?;
    let mut libraries = Vec::new();
    for (id, kind, library, mbid) in pending {
        let http = &state.metadata.http;
        let found = match (kind.as_str(), mbid.as_deref()) {
            ("artist", Some(mbid)) => crate::metadata::musicbrainz::artist(http, mbid).await,
            ("album", Some(mbid)) => crate::metadata::musicbrainz::album(http, mbid).await,
            _ => Ok(None),
        };
        let genres = match found {
            Ok(matched) => matched.map(|m| m.genres).unwrap_or_default(),
            // Unreachable now: tried again on the next round.
            Err(e) => {
                warn!(
                    item_id = id,
                    error = format!("{e:#}"),
                    "MusicBrainz genres not read"
                );
                return Ok(libraries);
            }
        };
        sqlx::query(
            "UPDATE items SET mb_genres_pending = 0,
                genres = CASE WHEN genres = '[]' AND instr(locked, '\"genres\"') = 0 THEN ? ELSE genres END WHERE id = ?",
        )
        .bind(serde_json::to_string(&genres)?)
        .bind(id)
        .execute(&state.db)
        .await?;
        if !libraries.contains(&library) {
            libraries.push(library);
        }
    }
    Ok(libraries)
}

/// Tells each library how much is left (its spinner stops at 0).
async fn progress(state: &AppState, libraries: &[i64]) -> anyhow::Result<()> {
    for library in libraries {
        let remaining: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM items WHERE library_id = ? AND (genre_pending != 0 OR mb_genres_pending != 0)",
        )
        .bind(library)
        .fetch_one(&state.db)
        .await?;
        state.events.publish(
            "genres.progress",
            serde_json::json!({ "library_id": library, "remaining": remaining }),
        );
    }
    Ok(())
}

/// Reads every waiting track and looks up every waiting match, a batch of each per round, then
/// gives artists without genres their albums'. Resumable: each item is cleared once done.
pub async fn pass(state: &AppState) -> anyhow::Result<()> {
    loop {
        let left: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM items WHERE genre_pending != 0 OR mb_genres_pending != 0",
        )
        .fetch_one(&state.db)
        .await?;
        if left == 0 {
            state.jobs.finish(JOB, "done");
        } else {
            state
                .jobs
                .start(JOB, "Reading genres", left, &[crate::jobs::Control::Pause]);
            state.jobs.hold(JOB).await;
        }
        let tracks: Vec<(i64, Option<i64>, i64, Option<String>)> = sqlx::query_as(
            "SELECT i.id, i.parent_id, i.library_id, (SELECT f.path FROM media_files f WHERE f.item_id = i.id LIMIT 1)
               FROM items i WHERE i.genre_pending != 0 ORDER BY i.id LIMIT ?",
        )
        .bind(BATCH)
        .fetch_all(&state.db)
        .await?;
        let mut libraries = if tracks.is_empty() {
            Vec::new()
        } else {
            read_tracks(state, tracks).await?
        };
        for library in look_up(state).await? {
            if !libraries.contains(&library) {
                libraries.push(library);
            }
        }
        if libraries.is_empty() {
            fill_artists(state).await?;
            // What's still counted isn't taken now (a lookup that keeps failing).
            state
                .jobs
                .finish(JOB, if left > 0 { "incomplete" } else { "done" });
            return Ok(());
        }
        progress(state, &libraries).await?;
    }
}

/// Reads these tracks' genres now, ahead of the others (played, or coming up in a queue).
pub fn read_now(state: &AppState, ids: Vec<i64>) {
    let state = state.clone();
    tokio::spawn(async move {
        let found: anyhow::Result<()> = async {
            let mut tracks = Vec::new();
            for id in ids {
                let track: Option<(i64, Option<i64>, i64, Option<String>)> = sqlx::query_as(
                    "SELECT i.id, i.parent_id, i.library_id, (SELECT f.path FROM media_files f WHERE f.item_id = i.id LIMIT 1)
                       FROM items i WHERE i.id = ? AND i.genre_pending != 0",
                )
                .bind(id)
                .fetch_optional(&state.db)
                .await?;
                tracks.extend(track);
            }
            if !tracks.is_empty() {
                let libraries = read_tracks(&state, tracks).await?;
                progress(&state, &libraries).await?;
            }
            Ok(())
        }
        .await;
        if let Err(e) = found {
            warn!(error = format!("{e:#}"), "genres not read now");
        }
    });
}

/// Artists without genres take their albums' (once those are known).
async fn fill_artists(state: &AppState) -> anyhow::Result<()> {
    let artists: Vec<i64> = sqlx::query_scalar(
        "SELECT a.id FROM items a WHERE a.kind = 'artist' AND a.genres = '[]'
           AND EXISTS (SELECT 1 FROM items b WHERE b.parent_id = a.id AND b.kind = 'album' AND b.genres != '[]')",
    )
    .fetch_all(&state.db)
    .await?;
    for artist in artists {
        fill_from_children(state, artist, "album").await?;
    }
    Ok(())
}

/// An item without genres of its own takes its children's (`kind`) most common ones.
async fn fill_from_children(state: &AppState, parent: i64, kind: &str) -> anyhow::Result<()> {
    let children: Vec<String> = sqlx::query_scalar(
        "SELECT genres FROM items WHERE parent_id = ? AND kind = ? AND genres != '[]'
           AND EXISTS (SELECT 1 FROM items p WHERE p.id = ? AND p.genres = '[]')",
    )
    .bind(parent)
    .bind(kind)
    .bind(parent)
    .fetch_all(&state.db)
    .await?;
    let top = most_common(
        children
            .iter()
            .map(|g| serde_json::from_str::<Vec<String>>(g).unwrap_or_default()),
    );
    if top.is_empty() {
        return Ok(());
    }
    sqlx::query("UPDATE items SET genres = ? WHERE id = ? AND genres = '[]' AND instr(locked, '\"genres\"') = 0")
        .bind(serde_json::to_string(&top)?)
        .bind(parent)
        .execute(&state.db)
        .await?;
    Ok(())
}

/// The genres most found across `lists` (each counted once per list), at most `INHERITED`;
/// ties keep the order they came in.
pub fn most_common(lists: impl Iterator<Item = Vec<String>>) -> Vec<String> {
    let mut counts: Vec<(String, usize)> = Vec::new();
    for list in lists {
        for genre in list {
            match counts
                .iter_mut()
                .find(|(g, _)| g.eq_ignore_ascii_case(&genre))
            {
                Some((_, n)) => *n += 1,
                None => counts.push((genre, 1)),
            }
        }
    }
    counts.sort_by_key(|c| std::cmp::Reverse(c.1));
    counts.into_iter().take(INHERITED).map(|(g, _)| g).collect()
}

#[cfg(test)]
mod tests {
    use super::{most_common, split};

    #[test]
    fn a_tag_names_one_genre_or_several() {
        assert_eq!(split("Rock"), ["Rock"]);
        assert_eq!(
            split("Rock; Pop/Electronic, rock"),
            ["Rock", "Pop", "Electronic"]
        );
        assert!(split(" ; ").is_empty());
    }

    #[test]
    fn the_most_common_genres_come_first() {
        let lists = [
            vec!["Rock".into()],
            vec!["Funk".into(), "rock".into()],
            vec!["Funk".into(), "Rock".into()],
        ];
        assert_eq!(most_common(lists.into_iter()), ["Rock", "Funk"]);
        assert!(most_common(std::iter::empty()).is_empty());
    }
}
