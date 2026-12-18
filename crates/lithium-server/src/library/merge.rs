//! One show, one artist: merges the rows a library holds twice for the same title (files named
//! two ways, a season folder taken for a show, an artist tagged with a guest) into one, with all
//! that was attached to them (watch state, ratings, playlists, plays…).

use std::collections::HashMap;
use std::path::Path;

use anyhow::Result;
use futures_util::future::BoxFuture;
use sqlx::SqliteConnection;

use super::parse;

/// Tables whose rows point at an item and follow it to the one it's merged into. A row the kept
/// item already has (the same playlist entry, rating…) stays its own: the other goes with `from`.
const FOLLOW: &[&str] = &[
    "plays",
    "playlist_items",
    "user_ratings",
    "collection_items",
    "link_plays",
    "linked_sources",
    "written_files",
    "downloads",
    "linked_copies",
    "linked_copy_files",
    "scrobble_queue",
    "track_sounds",
    "stations",
    "mixes",
    "assistant_recaps",
];

/// Moves `from` into `into` (same library and kind): its children (merged with the kept item's
/// own when they're the same season, episode or album), files and everything pointing at it, then
/// deletes it. `into` keeps its metadata.
pub(crate) fn merge_item(
    conn: &mut SqliteConnection,
    from: i64,
    into: i64,
) -> BoxFuture<'_, Result<()>> {
    Box::pin(async move {
        let children: Vec<(i64, String, String)> =
            sqlx::query_as("SELECT id, kind, match_key FROM items WHERE parent_id = ?")
                .bind(from)
                .fetch_all(&mut *conn)
                .await?;
        for (child, kind, key) in children {
            let same: Option<i64> = sqlx::query_scalar(
                "SELECT id FROM items WHERE parent_id = ? AND kind = ? AND match_key = ?",
            )
            .bind(into)
            .bind(&kind)
            .bind(&key)
            .fetch_optional(&mut *conn)
            .await?;
            match same {
                Some(same) => merge_item(conn, child, same).await?,
                None => {
                    sqlx::query("UPDATE items SET parent_id = ? WHERE id = ?")
                        .bind(into)
                        .bind(child)
                        .execute(&mut *conn)
                        .await?;
                }
            }
        }
        sqlx::query("UPDATE media_files SET item_id = ? WHERE item_id = ?")
            .bind(into)
            .bind(from)
            .execute(&mut *conn)
            .await?;
        // Watch state adds up: watched on either, plays of both, the latest position.
        sqlx::query(
            "INSERT INTO user_item_state (user_id, item_id, position, watched, play_count, last_played_at, duration)
             SELECT user_id, ?1, position, watched, play_count, last_played_at, duration
               FROM user_item_state WHERE item_id = ?2 AND true
             ON CONFLICT (user_id, item_id) DO UPDATE SET
               position = CASE WHEN coalesce(excluded.last_played_at, '') > coalesce(last_played_at, '')
                               THEN excluded.position ELSE position END,
               watched = max(watched, excluded.watched),
               play_count = play_count + excluded.play_count,
               last_played_at = nullif(max(coalesce(last_played_at, ''), coalesce(excluded.last_played_at, '')), ''),
               duration = coalesce(duration, excluded.duration)",
        )
        .bind(into)
        .bind(from)
        .execute(&mut *conn)
        .await?;
        for table in FOLLOW {
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "UPDATE OR IGNORE {table} SET item_id = ?1 WHERE item_id = ?2"
            )))
            .bind(into)
            .bind(from)
            .execute(&mut *conn)
            .await?;
        }
        sqlx::query(
            "UPDATE items SET added_at = min(added_at, (SELECT added_at FROM items WHERE id = ?2)) WHERE id = ?1",
        )
        .bind(into)
        .bind(from)
        .execute(&mut *conn)
        .await?;
        sqlx::query("DELETE FROM items WHERE id = ?")
            .bind(from)
            .execute(&mut *conn)
            .await?;
        Ok(())
    })
}

/// A show or artist as [`regroup`] sees it.
struct Top {
    id: i64,
    key: String,
    /// The key the scan gives it now.
    new_key: String,
    /// The name the scan gives it now, for one not matched yet.
    new_title: Option<String>,
    matched: bool,
    files: i64,
}

/// Gives a library's shows and artists the keys a scan makes now, merging those that end up with
/// the same one. Returns how many were merged away.
pub(crate) async fn regroup(conn: &mut SqliteConnection, library_id: i64) -> Result<u64> {
    let kind: Option<String> = sqlx::query_scalar("SELECT kind FROM libraries WHERE id = ?")
        .bind(library_id)
        .fetch_optional(&mut *conn)
        .await?;
    let tops = match kind.as_deref() {
        Some("shows") => shows(conn, library_id).await?,
        Some("music") => artists(conn, library_id).await?,
        _ => return Ok(0),
    };
    let mut groups: HashMap<String, Vec<Top>> = HashMap::new();
    for top in tops {
        groups.entry(top.new_key.clone()).or_default().push(top);
    }
    let mut merged = 0;
    let mut rekey = Vec::new();
    for (new_key, mut group) in groups {
        // Keep the matched one, then the one with the most files, then the oldest.
        group.sort_by_key(|t| (!t.matched, -t.files, t.id));
        let keep = &group[0];
        for other in &group[1..] {
            merge_item(conn, other.id, keep.id).await?;
            merged += 1;
        }
        if keep.key != new_key {
            rekey.push((
                keep.id,
                new_key,
                (!keep.matched).then(|| keep.new_title.clone()).flatten(),
            ));
        }
    }
    // In two steps, so a key moving from one item to another never meets itself.
    for (id, _, _) in &rekey {
        sqlx::query("UPDATE items SET match_key = char(1) || id WHERE id = ?")
            .bind(id)
            .execute(&mut *conn)
            .await?;
    }
    for (id, key, title) in &rekey {
        sqlx::query(
            "UPDATE items SET match_key = ?1, title = coalesce(?2, title), sort_title = coalesce(?3, sort_title),
                    metadata_status = CASE WHEN ?2 IS NULL THEN metadata_status ELSE 'pending' END
             WHERE id = ?4",
        )
        .bind(key)
        .bind(title)
        .bind(title.as_deref().map(parse::sort_title))
        .bind(id)
        .execute(&mut *conn)
        .await?;
    }
    Ok(merged + same_artists(conn, library_id).await?)
}

/// Shows by their first file, as a scan would group it now.
async fn shows(conn: &mut SqliteConnection, library_id: i64) -> Result<Vec<Top>> {
    let rows: Vec<(i64, String, bool, String, String, i64)> = sqlx::query_as(
        "WITH f AS (
           SELECT se.parent_id AS show_id, f.path, lf.path AS root,
                  row_number() OVER (PARTITION BY se.parent_id ORDER BY f.path) AS n,
                  count(*) OVER (PARTITION BY se.parent_id) AS files
             FROM items se
             JOIN items e ON e.parent_id = se.id
             JOIN media_files f ON f.item_id = e.id
             JOIN library_folders lf ON lf.id = f.folder_id
            WHERE se.library_id = ?1 AND se.kind = 'season')
         SELECT s.id, s.match_key, s.metadata_status = 'matched', f.path, f.root, f.files
           FROM items s JOIN f ON f.show_id = s.id AND f.n = 1
          WHERE s.library_id = ?1 AND s.parent_id IS NULL AND s.kind = 'show'",
    )
    .bind(library_id)
    .fetch_all(&mut *conn)
    .await?;
    // shortcut: a show is placed by its first file; one whose files a scan would now split
    // between two shows stays whole (a per-episode move would need new shows matched again).
    Ok(rows
        .into_iter()
        .filter_map(|(id, key, matched, path, root, files)| {
            let rel = Path::new(&path)
                .strip_prefix(&root)
                .unwrap_or(Path::new(&path));
            let show = parse::parse_episode(rel)?.show;
            Some(Top {
                id,
                key,
                new_key: parse::normalize(&show),
                new_title: Some(parse::show_title(&show).title),
                matched,
                files,
            })
        })
        .collect())
}

/// Artists by the key their name gives now.
async fn artists(conn: &mut SqliteConnection, library_id: i64) -> Result<Vec<Top>> {
    let rows: Vec<(i64, String, bool, i64)> = sqlx::query_as(
        "SELECT a.id, a.match_key, a.metadata_status = 'matched',
                (SELECT count(*) FROM items al JOIN items t ON t.parent_id = al.id
                   JOIN media_files f ON f.item_id = t.id WHERE al.parent_id = a.id)
           FROM items a WHERE a.library_id = ? AND a.parent_id IS NULL AND a.kind = 'artist'",
    )
    .bind(library_id)
    .fetch_all(&mut *conn)
    .await?;
    Ok(rows
        .into_iter()
        .map(|(id, key, matched, files)| Top {
            new_key: parse::artist_key(&key),
            id,
            key,
            new_title: None,
            matched,
            files,
        })
        .collect())
}

/// Merges artists matched to the same MusicBrainz artist when the tag names that artist first
/// ("Pentatonix & Lang Lang" into Pentatonix) or in another order ("Ronson, Mark"). A guest tagged
/// first, or a wrong match ("Pink" taken for Pink Floyd), stays apart.
pub(crate) async fn same_artists(conn: &mut SqliteConnection, library_id: i64) -> Result<u64> {
    let rows: Vec<(i64, String, String, String, i64)> = sqlx::query_as(
        "SELECT a.id, json_extract(a.external_ids, '$.musicbrainz'), a.title, a.match_key,
                (SELECT count(*) FROM items al JOIN items t ON t.parent_id = al.id
                   JOIN media_files f ON f.item_id = t.id WHERE al.parent_id = a.id)
           FROM items a
          WHERE a.library_id = ?1 AND a.parent_id IS NULL AND a.kind = 'artist' AND a.metadata_status = 'matched'
            AND json_extract(a.external_ids, '$.musicbrainz') IN (
                SELECT json_extract(external_ids, '$.musicbrainz') FROM items
                 WHERE library_id = ?1 AND parent_id IS NULL AND kind = 'artist'
                   AND metadata_status = 'matched' AND json_extract(external_ids, '$.musicbrainz') IS NOT NULL
                 GROUP BY 1 HAVING count(*) > 1)",
    )
    .bind(library_id)
    .fetch_all(&mut *conn)
    .await?;
    let mut groups: HashMap<String, Vec<(i64, String, String, i64)>> = HashMap::new();
    for (id, mbid, title, key, files) in rows {
        groups
            .entry(mbid)
            .or_default()
            .push((id, title, key, files));
    }
    let mut merged = 0;
    for (_, mut group) in groups {
        let name = parse::artist_key(&group[0].1);
        // Keep the one tagged with the artist's own name, then the one with the most files.
        group.sort_by_key(|(id, _, key, files)| (*key != name, -files, *id));
        let keep = group[0].0;
        for (id, _, key, _) in &group[1..] {
            if parse::names_artist(key, &name) {
                merge_item(conn, *id, keep).await?;
                merged += 1;
            }
        }
    }
    Ok(merged)
}
