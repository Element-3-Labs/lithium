//! Linked servers' music: their artists, albums and songs, placed in a music library here. Only
//! what is shown is copied; each song streams from its server.

use std::collections::{BTreeMap, HashMap, HashSet};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::{Sqlite, Transaction};
use utoipa::ToSchema;

use super::{CatalogTitle, to_json};
use crate::AppState;
use crate::api::edits::unless_locked;
use crate::auth::{self, NOW};
use crate::error::ApiError;
use crate::library::parse;

/// A song a linked server shares, with its newest file.
#[derive(Debug, Serialize, Deserialize, ToSchema, sqlx::FromRow)]
pub struct CatalogTrack {
    pub id: i64,
    pub title: String,
    pub number: Option<i64>,
    #[sqlx(json)]
    pub genres: Vec<String>,
    #[sqlx(json)]
    pub external_ids: BTreeMap<String, String>,
    pub file_id: i64,
    pub size: i64,
    /// The file's extension (`flac`).
    pub container: String,
    /// Seconds.
    pub length: Option<f64>,
    /// Bits per second.
    pub bitrate: Option<i64>,
    pub codec: Option<String>,
    pub sample_rate: Option<i64>,
    pub channels: Option<i64>,
    /// Measured loudness (LUFS) and true peak (dBTP), for volume leveling.
    pub loudness: Option<f64>,
    pub peak: Option<f64>,
    /// How it sounds (base64), and the model that says so: "sounds like" here without its file.
    pub sound: Option<String>,
    pub sound_model: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct CatalogAlbum {
    pub artist: CatalogTitle,
    pub album: CatalogTitle,
    pub loudness: Option<f64>,
    pub peak: Option<f64>,
    pub tracks: Vec<CatalogTrack>,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct MusicPage {
    pub albums: Vec<CatalogAlbum>,
    /// The `after` of the next page; null on the last.
    pub next: Option<i64>,
}

/// Items (an artist or an album) whose stored artwork is out of date, to clear once committed.
type Changed = Vec<i64>;

/// Places a page of albums in library `target`, all or none. Returns whether an album or song was made.
pub(super) async fn place_page(
    state: &AppState,
    link_id: i64,
    link_library: i64,
    target: i64,
    page: &MusicPage,
    seen: &mut HashSet<i64>,
) -> Result<bool, ApiError> {
    let mut changed = Changed::new();
    let mut made = false;
    let mut tx = crate::db::begin_write(&state.db).await?;
    for album in &page.albums {
        made |= place_album(
            &mut tx,
            (link_id, link_library),
            target,
            album,
            seen,
            &mut changed,
        )
        .await?;
    }
    tx.commit().await?;
    state.sonic.changed();
    for id in changed {
        crate::metadata::images::clear(&state.metadata.images_dir, id, "poster").await?;
    }
    Ok(made)
}

async fn place_album(
    tx: &mut Transaction<'_, Sqlite>,
    (link_id, link_library): (i64, i64),
    target: i64,
    from: &CatalogAlbum,
    seen: &mut HashSet<i64>,
    changed: &mut Changed,
) -> Result<bool, ApiError> {
    let artist = match find_artist(tx, target, &from.artist).await? {
        Some(id) => id,
        None => {
            let key = parse::artist_key(&from.artist.title);
            make(tx, target, None, "artist", &from.artist, &key).await?
        }
    };
    take_info(tx, link_id, artist, &from.artist, None, changed).await?;

    let mut made = false;
    let album = match find_album(tx, link_id, artist, from).await? {
        Some(id) => id,
        None => {
            made = true;
            // Not the key a scan gives: an album of this name here may be another edition.
            let key = format!("link:{link_id}:{}", from.album.id);
            make(tx, target, Some(artist), "album", &from.album, &key).await?
        }
    };
    let loudness = Some((from.loudness, from.peak));
    take_info(tx, link_id, album, &from.album, loudness, changed).await?;

    let mut here = songs(tx, link_id, album).await?;
    for track in &from.tracks {
        let key = song_key(&track.title);
        // This server's own song first, then the one made for it, then another link's.
        let found = here
            .iter()
            .enumerate()
            .filter(|(_, s)| {
                s.remote == Some(track.id) || (s.remote.is_none() && song_key(&s.title) == key)
            })
            .min_by_key(|(_, s)| (!s.own, s.remote.is_none(), s.number != track.number))
            .map(|(at, _)| at);
        let item = match found {
            Some(at) => {
                let song = here.swap_remove(at);
                if song.remote.is_some() {
                    update_song(tx, song.id, track).await?;
                }
                song.id
            }
            None => {
                made = true;
                make_song(tx, link_id, target, album, track).await?
            }
        };
        add_song_source(tx, (link_id, link_library), item, track).await?;
        seen.insert(track.file_id);
    }
    Ok(made)
}

/// This library's artist for `artist`: by MusicBrainz id, else by name (as a scan finds it).
async fn find_artist(
    tx: &mut Transaction<'_, Sqlite>,
    target: i64,
    artist: &CatalogTitle,
) -> Result<Option<i64>, ApiError> {
    Ok(sqlx::query_scalar(
        "SELECT id FROM items WHERE library_id = ?1 AND parent_id IS NULL AND kind = 'artist'
           AND (match_key = ?2 OR json_extract(external_ids, '$.musicbrainz') = ?3)
         ORDER BY coalesce(json_extract(external_ids, '$.musicbrainz') = ?3, 0) DESC, id LIMIT 1",
    )
    .bind(target)
    .bind(parse::artist_key(&artist.title))
    .bind(artist.external_ids.get("musicbrainz"))
    .fetch_optional(&mut **tx)
    .await?)
}

/// The artist's album for `from`: one of this server's own (or another link's) that is certainly
/// the same, else the one made for it before.
async fn find_album(
    tx: &mut Transaction<'_, Sqlite>,
    link_id: i64,
    artist: i64,
    from: &CatalogAlbum,
) -> Result<Option<i64>, ApiError> {
    let albums: Vec<(i64, String, Option<String>, bool)> = sqlx::query_as(
        "SELECT id, title, json_extract(external_ids, '$.musicbrainz'), link_id IS ?2 FROM items
         WHERE parent_id = ?1 AND kind = 'album' ORDER BY link_id IS NOT NULL, id",
    )
    .bind(artist)
    .bind(link_id)
    .fetch_all(&mut **tx)
    .await?;
    let theirs: Vec<String> = from.tracks.iter().map(|t| song_key(&t.title)).collect();
    let mbid = from.album.external_ids.get("musicbrainz");
    for (id, title, own_mbid, same_link) in albums {
        let same_album = match (mbid, &own_mbid) {
            (Some(a), Some(b)) => a == b,
            _ => parse::normalize(&title) == parse::normalize(&from.album.title),
        };
        if same_link || !same_album {
            continue;
        }
        let ours: Vec<String> =
            sqlx::query_scalar::<_, String>("SELECT title FROM items WHERE parent_id = ?")
                .bind(id)
                .fetch_all(&mut **tx)
                .await?
                .iter()
                .map(|t| song_key(t))
                .collect();
        if within(&theirs, &ours) || within(&ours, &theirs) {
            return Ok(Some(id));
        }
    }
    Ok(sqlx::query_scalar(
        "SELECT id FROM items WHERE parent_id = ? AND kind = 'album' AND link_id = ? AND link_remote_id = ?",
    )
    .bind(artist)
    .bind(link_id)
    .bind(from.album.id)
    .fetch_optional(&mut **tx)
    .await?)
}

/// Whether every song of `part` is in `whole`, each counted once: another edition (a remaster, a
/// live one) names its songs otherwise, and stays another album.
fn within(part: &[String], whole: &[String]) -> bool {
    let mut left: HashMap<&str, usize> = HashMap::new();
    for song in whole {
        *left.entry(song).or_default() += 1;
    }
    !part.is_empty()
        && part.iter().all(|song| {
            left.get_mut(song.as_str())
                .filter(|n| **n > 0)
                .map(|n| *n -= 1)
                .is_some()
        })
}

/// A song's name to compare: without case or punctuation, unless that's all there is of it.
fn song_key(title: &str) -> String {
    let key = parse::normalize(title);
    if key.is_empty() {
        title.trim().to_owned()
    } else {
        key
    }
}

/// A song of an album here.
#[derive(sqlx::FromRow)]
struct Song {
    id: i64,
    title: String,
    number: Option<i64>,
    /// The link's song it was made for.
    remote: Option<i64>,
    own: bool,
}

async fn songs(
    tx: &mut Transaction<'_, Sqlite>,
    link_id: i64,
    album: i64,
) -> Result<Vec<Song>, ApiError> {
    Ok(sqlx::query_as(
        "SELECT i.id, i.title, i.index_number AS number, CASE WHEN i.link_id = ?2 THEN i.link_remote_id END AS remote,
                EXISTS (SELECT 1 FROM media_files f WHERE f.item_id = i.id) AS own
         FROM items i WHERE i.parent_id = ?1 AND i.kind = 'track' ORDER BY i.id",
    )
    .bind(album)
    .bind(link_id)
    .fetch_all(&mut **tx)
    .await?)
}

/// Makes an artist or an album; its info follows (`take_info`).
async fn make(
    tx: &mut Transaction<'_, Sqlite>,
    library: i64,
    parent: Option<i64>,
    kind: &str,
    title: &CatalogTitle,
    key: &str,
) -> Result<i64, ApiError> {
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO items (library_id, parent_id, kind, title, sort_title, match_key, year, metadata_status, added_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'linked', {NOW}) RETURNING id"
    )))
    .bind(library)
    .bind(parent)
    .bind(kind)
    .bind(&title.title)
    .bind(parse::sort_title(&title.title))
    .bind(key)
    .bind(title.year)
    .fetch_one(&mut **tx)
    .await?)
}

/// An artist or album here only through links takes its info and picture from link `link_id` when
/// they changed there (unless another link gives them). One with songs of this server's own is
/// matched here, as any other ([`settle`]).
async fn take_info(
    tx: &mut Transaction<'_, Sqlite>,
    link_id: i64,
    id: i64,
    from: &CatalogTitle,
    loudness: Option<(Option<f64>, Option<f64>)>,
    changed: &mut Changed,
) -> Result<(), ApiError> {
    let own: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM items t JOIN media_files f ON f.item_id = t.id WHERE t.parent_id = ?1)
             OR EXISTS (SELECT 1 FROM items a JOIN items t ON t.parent_id = a.id JOIN media_files f ON f.item_id = t.id
                        WHERE a.parent_id = ?1)",
    )
    .bind(id)
    .fetch_one(&mut **tx)
    .await?;
    if own {
        return Ok(());
    }
    let (loudness, peak) = loudness.unwrap_or_default();
    let stamp = auth::token_hash(&format!("{}{loudness:?}{peak:?}", to_json(from)?));
    let taken = sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE items SET link_id = ?1, link_remote_id = ?2, link_poster = ?3, link_updated = ?4, metadata_status = 'linked',
            title = {}, sort_title = {}, year = {}, air_date = {}, overview = {}, genres = {}, studios = {},
            external_ids = ?12, content_rating = ?13, min_age = ?14, album_loudness = ?15, album_peak = ?16,
            metadata_updated_at = {NOW}, poster = NULL, colors = CASE WHEN local_poster IS NOT NULL THEN colors END
         WHERE id = ?17 AND (link_id IS NULL OR link_id = ?1) AND (link_updated IS NOT ?4 OR link_remote_id IS NOT ?2)",
        unless_locked("title", "?5"),
        unless_locked("sort_title", "?6"),
        unless_locked("year", "?7"),
        unless_locked("air_date", "?8"),
        unless_locked("overview", "?9"),
        unless_locked("genres", "?10"),
        unless_locked("studios", "?11"),
    )))
    .bind(link_id)
    .bind(from.id)
    .bind(from.has_poster)
    .bind(stamp)
    .bind(&from.title)
    .bind(parse::sort_title(&from.title))
    .bind(from.year)
    .bind(&from.air_date)
    .bind(&from.overview)
    .bind(to_json(&from.genres)?)
    .bind(to_json(&from.studios)?)
    .bind(to_json(&from.external_ids)?)
    .bind(&from.content_rating)
    .bind(from.min_age)
    .bind(loudness)
    .bind(peak)
    .bind(id)
    .execute(&mut **tx)
    .await?;
    if taken.rows_affected() > 0 {
        changed.push(id);
    }
    Ok(())
}

async fn make_song(
    tx: &mut Transaction<'_, Sqlite>,
    link_id: i64,
    library: i64,
    album: i64,
    track: &CatalogTrack,
) -> Result<i64, ApiError> {
    let id = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO items (library_id, parent_id, kind, title, sort_title, match_key, metadata_status, added_at, link_id, link_remote_id)
         VALUES (?, ?, 'track', ?, ?, ?, 'none', {NOW}, ?, ?) RETURNING id"
    )))
    .bind(library)
    .bind(album)
    .bind(&track.title)
    .bind(parse::sort_title(&track.title))
    .bind(format!("link:{link_id}:{}", track.id))
    .bind(link_id)
    .bind(track.id)
    .fetch_one(&mut **tx)
    .await?;
    update_song(tx, id, track).await?;
    Ok(id)
}

async fn update_song(
    tx: &mut Transaction<'_, Sqlite>,
    id: i64,
    track: &CatalogTrack,
) -> Result<(), ApiError> {
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE items SET title = {}, sort_title = {}, index_number = ?3, genres = {}, external_ids = ?5 WHERE id = ?6",
        unless_locked("title", "?1"),
        unless_locked("sort_title", "?2"),
        unless_locked("genres", "?4"),
    )))
    .bind(&track.title)
    .bind(parse::sort_title(&track.title))
    .bind(track.number)
    .bind(to_json(&track.genres)?)
    .bind(to_json(&track.external_ids)?)
    .bind(id)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

/// Records the song's file on its server as a source of `item`, and how it sounds.
async fn add_song_source(
    tx: &mut Transaction<'_, Sqlite>,
    (link_id, link_library): (i64, i64),
    item: i64,
    track: &CatalogTrack,
) -> Result<(), ApiError> {
    // Both come from the other server: never a folder in a name, only letters in an extension.
    let container: String = track
        .container
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(8)
        .collect();
    let file_name = format!("{}.{container}", track.title.replace(['/', '\\'], "_"));
    let probe = json!({
        "container": container,
        "duration": track.length,
        "bitrate": track.bitrate,
        "audio": [{ "codec": track.codec, "sample_rate": track.sample_rate, "channels": track.channels }],
    });
    let source: i64 = sqlx::query_scalar(
        "INSERT INTO linked_sources (link_id, link_library_id, item_id, remote_file_id, size, length, file_name, probe, loudness, loudness_peak)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (link_id, remote_file_id) DO UPDATE SET link_library_id = excluded.link_library_id,
            item_id = excluded.item_id, size = excluded.size, length = excluded.length, file_name = excluded.file_name,
            probe = excluded.probe, loudness = excluded.loudness, loudness_peak = excluded.loudness_peak
         RETURNING id",
    )
    .bind(link_id)
    .bind(link_library)
    .bind(item)
    .bind(track.file_id)
    .bind(track.size)
    .bind(track.length)
    .bind(file_name)
    .bind(probe.to_string())
    .bind(track.loudness)
    .bind(track.peak)
    .fetch_one(&mut **tx)
    .await?;
    if let (Some(sound), Some(model)) = (&track.sound, &track.sound_model)
        && let Ok(vector) = STANDARD.decode(sound)
        && vector.len() == crate::sonic::DIM
    {
        // A song with a file here is listened to here.
        sqlx::query(
            "INSERT INTO track_sounds (item_id, file_id, model, vector, analyzed_at)
             SELECT ?1, ?2, ?3, ?4, datetime('now') WHERE NOT EXISTS (SELECT 1 FROM media_files WHERE item_id = ?1)
             ON CONFLICT (item_id) DO UPDATE SET file_id = excluded.file_id, model = excluded.model,
                vector = excluded.vector, error = NULL",
        )
        .bind(item)
        .bind(-source)
        .bind(model)
        .bind(vector)
        .execute(&mut **tx)
        .await?;
    }
    Ok(())
}

/// After a scan added songs to `library`: artists and albums that were here only through links are
/// now matched here, and the links shown in it are copied again at their next check, so an album
/// that came by a link joins the same one just added.
pub async fn settle(db: &sqlx::SqlitePool, library: i64) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE items SET metadata_status = 'pending', link_id = NULL, link_remote_id = NULL,
            link_updated = NULL, link_poster = 0
         WHERE library_id = ? AND kind IN ('artist', 'album') AND metadata_status = 'linked'
           AND (EXISTS (SELECT 1 FROM items t JOIN media_files f ON f.item_id = t.id WHERE t.parent_id = items.id)
                OR EXISTS (SELECT 1 FROM items a JOIN items t ON t.parent_id = a.id JOIN media_files f ON f.item_id = t.id
                           WHERE a.parent_id = items.id))",
    )
    .bind(library)
    .execute(db)
    .await?;
    sqlx::query(
        "UPDATE links SET stamp = NULL WHERE id IN
            (SELECT link_id FROM link_libraries WHERE target_library_id = ? AND kind = 'music')",
    )
    .bind(library)
    .execute(db)
    .await?;
    Ok(())
}

/// Moves the albums only link library `link_library` brought from library `before` to `target`,
/// under its artists: the same items, so people's favorites, playlists and history stay.
pub async fn move_albums(
    state: &AppState,
    link_library: i64,
    before: i64,
    target: i64,
) -> Result<(), ApiError> {
    let mut tx = crate::db::begin_write(&state.db).await?;
    let albums: Vec<(i64, i64)> = sqlx::query_as(
        "SELECT DISTINCT al.id, al.parent_id FROM linked_sources s
         JOIN items t ON t.id = s.item_id JOIN items al ON al.id = t.parent_id
         WHERE s.link_library_id = ? AND al.library_id = ? AND al.link_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM items x JOIN media_files f ON f.item_id = x.id WHERE x.parent_id = al.id)",
    )
    .bind(link_library)
    .bind(before)
    .fetch_all(&mut *tx)
    .await?;
    for (album, artist) in albums {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "INSERT OR IGNORE INTO items (library_id, kind, title, sort_title, match_key, metadata_status, added_at)
             SELECT ?, kind, title, sort_title, match_key, 'linked', {NOW} FROM items WHERE id = ?"
        )))
        .bind(target)
        .bind(artist)
        .execute(&mut *tx)
        .await?;
        sqlx::query(
            "UPDATE items SET library_id = ?1, parent_id = (SELECT n.id FROM items n JOIN items o ON o.id = ?2
                WHERE n.library_id = ?1 AND n.parent_id IS NULL AND n.kind = 'artist' AND n.match_key = o.match_key)
             WHERE id = ?3",
        )
        .bind(target)
        .bind(artist)
        .bind(album)
        .execute(&mut *tx)
        .await?;
        sqlx::query("UPDATE items SET library_id = ? WHERE parent_id = ?")
            .bind(target)
            .bind(album)
            .execute(&mut *tx)
            .await?;
    }
    crate::library::scan::remove_orphans(&mut tx, before).await?;
    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{song_key, within};

    #[test]
    fn an_album_is_the_same_when_one_has_all_the_others_songs() {
        let songs = |list: &[&str]| list.iter().map(|s| song_key(s)).collect::<Vec<_>>();
        let album = songs(&["One More Time", "Aerodynamic", "Interlude", "Interlude"]);
        assert!(within(&songs(&["one more time!", "Aerodynamic"]), &album));
        assert!(within(&songs(&["Interlude", "Interlude"]), &album));
        // A song too many, another edition's names, or nothing: not it.
        assert!(!within(
            &songs(&["Interlude", "Interlude", "Interlude"]),
            &album
        ));
        assert!(!within(&songs(&["Aerodynamic (Live)"]), &album));
        assert!(!within(&[], &album));
        // Songs named with signs only are still told apart.
        assert_ne!(song_key("+"), song_key("÷"));
    }
}
