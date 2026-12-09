//! Browsing, lists and search: artists, albums and songs of the music libraries the person can
//! see, as Subsonic's `ArtistID3`, `AlbumID3` and `Child` (and their older folder forms).

use serde_json::{Value, json};
use sqlx::sqlite::SqliteRow;

use super::{Fail, MISSING, Params, Reply};
use crate::AppState;
use crate::api::items::MUSIC_GENRES;
use crate::auth::CurrentUser;
use crate::library::{item_visible, library_access};

/// Articles `sort_title` leaves out when it sorts (`library::parse::sort_title`).
const IGNORED_ARTICLES: &str = "The A An";

/// A value bound to a numbered parameter (`?1`, `?2`…).
pub(crate) enum Bind {
    Int(i64),
    Text(String),
}

pub(crate) async fn fetch<T>(state: &AppState, sql: &str, binds: Vec<Bind>) -> Result<Vec<T>, Fail>
where
    T: for<'r> sqlx::FromRow<'r, SqliteRow> + Send + Unpin,
{
    let mut query = sqlx::query_as::<_, T>(sqlx::AssertSqlSafe(sql));
    for bind in binds {
        query = match bind {
            Bind::Int(v) => query.bind(v),
            Bind::Text(v) => query.bind(v),
        };
    }
    Ok(query.fetch_all(&state.db).await?)
}

/// SQL condition: item `i` is in a music library, and `user` may see it.
pub(crate) fn music(i: &str, user: &CurrentUser) -> String {
    format!(
        "{i}.library_id IN (SELECT id FROM libraries WHERE kind = 'music') AND {}",
        item_visible(i, user)
    )
}

/// `AND` the library of `i` is `musicFolderId`, when given.
fn folder(i: &str, params: &Params) -> Result<String, Fail> {
    Ok(params
        .int("musicFolderId")?
        .map(|id| format!(" AND {i}.library_id = {id}"))
        .unwrap_or_default())
}

/// The person's Favorites (stars), as an SQL expression of its id.
fn favorites(user: &CurrentUser) -> String {
    format!(
        "(SELECT id FROM playlists WHERE owner_id = {} AND kind = 'favorites')",
        user.user.id
    )
}

/// SQL condition: item `x` has a picture of its own (not a drawn cover).
fn picture(x: &str) -> String {
    format!("coalesce({x}.local_poster, {x}.poster, {x}.poster_remote) IS NOT NULL")
}

/// Probed duration of track `t`'s newest file.
fn duration(t: &str) -> String {
    format!(
        "(SELECT CAST(json_extract(f.probe, '$.duration') AS REAL) FROM media_files f
          WHERE f.item_id = {t}.id ORDER BY f.id DESC LIMIT 1)"
    )
}

/// When an album or artist was starred: every track under it (`t`, by `under`) is in Favorites.
fn starred_container(user: &CurrentUser, under: &str) -> String {
    let fav = favorites(user);
    format!(
        "CASE WHEN EXISTS (SELECT 1 FROM items t WHERE t.kind = 'track' AND {under})
           AND NOT EXISTS (SELECT 1 FROM items t WHERE t.kind = 'track' AND {under}
             AND NOT EXISTS (SELECT 1 FROM playlist_items e WHERE e.playlist_id = {fav} AND e.item_id = t.id))
         THEN (SELECT max(e.added_at) FROM items t JOIN playlist_items e ON e.item_id = t.id
               WHERE e.playlist_id = {fav} AND {under}) END"
    )
}

fn rating(user: &CurrentUser) -> String {
    format!(
        "(SELECT r.rating FROM user_ratings r WHERE r.user_id = {} AND r.item_id = i.id)",
        user.user.id
    )
}

// ---- Rows ----

#[derive(Clone, sqlx::FromRow)]
pub(crate) struct SongRow {
    pub id: i64,
    pub album_id: Option<i64>,
    pub title: String,
    pub sort_title: String,
    pub index_number: Option<i64>,
    pub year: Option<i64>,
    pub added_at: String,
    pub genres: String,
    pub musicbrainz: Option<String>,
    pub album: Option<String>,
    pub artist_id: Option<i64>,
    pub artist: Option<String>,
    pub cover: Option<i64>,
    pub library_id: i64,
    pub file_id: Option<i64>,
    pub path: Option<String>,
    pub size: Option<i64>,
    pub duration: Option<f64>,
    pub bitrate: Option<i64>,
    pub codec: Option<String>,
    pub sample_rate: Option<i64>,
    pub channels: Option<i64>,
    pub play_count: i64,
    pub played: Option<String>,
    pub starred: Option<String>,
    pub rating: Option<f64>,
}

/// Songs the person can see, `rest` adding conditions (on `i`, the album `al`, the artist `ar`)
/// and the order.
pub(crate) fn song_sql(user: &CurrentUser, rest: &str) -> String {
    let u = user.user.id;
    format!(
        "SELECT i.id, al.id AS album_id, i.title, i.sort_title, i.index_number,
            coalesce(i.year, al.year) AS year, i.added_at, {MUSIC_GENRES} AS genres,
            json_extract(i.external_ids, '$.musicbrainz') AS musicbrainz,
            al.title AS album, ar.id AS artist_id, ar.title AS artist,
            CASE WHEN {} THEN al.id END AS cover, i.library_id,
            f.id AS file_id, f.path, f.size,
            CAST(json_extract(f.probe, '$.duration') AS REAL) AS duration,
            CAST(json_extract(f.probe, '$.bitrate') AS INTEGER) AS bitrate,
            json_extract(f.probe, '$.audio[0].codec') AS codec,
            CAST(json_extract(f.probe, '$.audio[0].sample_rate') AS INTEGER) AS sample_rate,
            CAST(json_extract(f.probe, '$.audio[0].channels') AS INTEGER) AS channels,
            coalesce(s.play_count, 0) AS play_count, s.last_played_at AS played,
            (SELECT e.added_at FROM playlist_items e WHERE e.playlist_id = {} AND e.item_id = i.id) AS starred,
            {} AS rating
         FROM items i
         LEFT JOIN items al ON al.id = i.parent_id
         LEFT JOIN items ar ON ar.id = al.parent_id
         LEFT JOIN media_files f ON f.id = (SELECT max(m.id) FROM media_files m WHERE m.item_id = i.id)
         LEFT JOIN user_item_state s ON s.item_id = i.id AND s.user_id = {u}
         WHERE i.kind = 'track' AND {} {rest}",
        picture("al"),
        favorites(user),
        rating(user),
        music("i", user),
    )
}

#[derive(sqlx::FromRow)]
pub(crate) struct AlbumRow {
    pub id: i64,
    pub title: String,
    pub sort_title: String,
    pub year: Option<i64>,
    pub added_at: String,
    pub genres: String,
    pub musicbrainz: Option<String>,
    pub overview: Option<String>,
    pub artist_id: Option<i64>,
    pub artist: Option<String>,
    pub cover: Option<i64>,
    pub song_count: i64,
    pub duration: f64,
    pub play_count: i64,
    pub played: Option<String>,
    pub starred: Option<String>,
    pub rating: Option<f64>,
}

/// The expression of an album's star (album `i`).
fn album_starred(user: &CurrentUser) -> String {
    starred_container(user, "t.parent_id = i.id")
}

/// Albums the person can see, `rest` adding conditions (on `i` and the artist `ar`) and the order.
pub(crate) fn album_sql(user: &CurrentUser, rest: &str) -> String {
    let u = user.user.id;
    format!(
        "SELECT i.id, i.title, i.sort_title, i.year, i.added_at, {MUSIC_GENRES} AS genres,
            json_extract(i.external_ids, '$.musicbrainz') AS musicbrainz, i.overview,
            ar.id AS artist_id, ar.title AS artist,
            CASE WHEN {} THEN i.id END AS cover,
            (SELECT count(*) FROM items t WHERE t.parent_id = i.id AND t.kind = 'track') AS song_count,
            (SELECT coalesce(sum({}), 0.0) FROM items t WHERE t.parent_id = i.id AND t.kind = 'track') AS duration,
            (SELECT coalesce(sum(u.play_count), 0) FROM items t JOIN user_item_state u ON u.item_id = t.id
             WHERE t.parent_id = i.id AND u.user_id = {u}) AS play_count,
            (SELECT max(u.last_played_at) FROM items t JOIN user_item_state u ON u.item_id = t.id
             WHERE t.parent_id = i.id AND u.user_id = {u}) AS played,
            {} AS starred, {} AS rating
         FROM items i LEFT JOIN items ar ON ar.id = i.parent_id
         WHERE i.kind = 'album' AND {} {rest}",
        picture("i"),
        duration("t"),
        album_starred(user),
        rating(user),
        music("i", user),
    )
}

#[derive(sqlx::FromRow)]
pub(crate) struct ArtistRow {
    pub id: i64,
    pub title: String,
    pub sort_title: String,
    pub musicbrainz: Option<String>,
    pub overview: Option<String>,
    pub cover: Option<i64>,
    pub album_count: i64,
    pub starred: Option<String>,
    pub rating: Option<f64>,
}

fn artist_starred(user: &CurrentUser) -> String {
    starred_container(
        user,
        "t.parent_id IN (SELECT a.id FROM items a WHERE a.parent_id = i.id)",
    )
}

/// Artists the person can see, `rest` adding conditions (on `i`) and the order. An artist
/// without a picture shows its newest album's.
pub(crate) fn artist_sql(user: &CurrentUser, rest: &str) -> String {
    format!(
        "SELECT i.id, i.title, i.sort_title, json_extract(i.external_ids, '$.musicbrainz') AS musicbrainz,
            i.overview,
            coalesce(CASE WHEN {} THEN i.id END,
                (SELECT a.id FROM items a WHERE a.parent_id = i.id AND {}
                 ORDER BY coalesce(a.air_date, a.year || '') DESC, a.id DESC LIMIT 1)) AS cover,
            (SELECT count(*) FROM items a WHERE a.parent_id = i.id AND a.kind = 'album') AS album_count,
            {} AS starred, {} AS rating
         FROM items i
         WHERE i.kind = 'artist' AND {} {rest}",
        picture("i"),
        picture("a"),
        artist_starred(user),
        rating(user),
        music("i", user),
    )
}

// ---- JSON ----

fn id(id: Option<i64>) -> Value {
    id.map_or(Value::Null, |id| id.to_string().into())
}

/// A 0–10 rating as Subsonic's 1–5 stars; none when unrated.
fn stars(rating: Option<f64>) -> Option<i64> {
    rating
        .map(|r| (r / 2.0).round() as i64)
        .filter(|s| (1..=5).contains(s))
}

fn genre_list(genres: &str) -> Vec<String> {
    serde_json::from_str(genres).unwrap_or_default()
}

fn genre_names(genres: &[String]) -> Value {
    genres.iter().map(|g| json!({ "name": g })).collect()
}

/// MIME type of an audio file by its extension.
pub(crate) fn content_type(suffix: &str) -> &'static str {
    match suffix {
        "mp3" => "audio/mpeg",
        "flac" => "audio/flac",
        "m4a" | "m4b" | "mp4" | "aac" | "alac" => "audio/mp4",
        "ogg" | "oga" | "opus" => "audio/ogg",
        "wav" => "audio/wav",
        "aif" | "aiff" => "audio/aiff",
        "wma" => "audio/x-ms-wma",
        "ape" => "audio/x-ape",
        "wv" => "audio/x-wavpack",
        "dsf" => "audio/x-dsf",
        _ => "application/octet-stream",
    }
}

pub(crate) fn suffix(path: &str) -> String {
    std::path::Path::new(path)
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

fn artist_refs(artist_id: Option<i64>, artist: Option<&str>) -> Value {
    match (artist_id, artist) {
        (Some(id), Some(name)) => json!([{ "id": id.to_string(), "name": name }]),
        _ => json!([]),
    }
}

/// A song as Subsonic's `Child`.
pub(crate) fn song_json(s: &SongRow) -> Value {
    let genres = genre_list(&s.genres);
    let suffix = s.path.as_deref().map(suffix);
    let file = s.path.as_deref().and_then(|p| {
        std::path::Path::new(p)
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
    });
    let path = file.map(|file| {
        format!(
            "{}/{}/{file}",
            s.artist.as_deref().unwrap_or("Unknown artist"),
            s.album.as_deref().unwrap_or("Unknown album")
        )
    });
    json!({
        "id": s.id.to_string(),
        "parent": id(s.album_id),
        "isDir": false,
        "title": s.title,
        "album": s.album,
        "artist": s.artist,
        "track": s.index_number,
        "year": s.year,
        "genre": genres.first(),
        "coverArt": id(s.cover),
        "size": s.size,
        "contentType": suffix.as_deref().map(content_type),
        "suffix": suffix,
        "duration": s.duration.map(|d| d.round() as i64),
        "bitRate": s.bitrate.map(|b| (b as f64 / 1000.0).round() as i64),
        "samplingRate": s.sample_rate.unwrap_or(0),
        "channelCount": s.channels.unwrap_or(0),
        "path": path,
        "isVideo": false,
        "playCount": s.play_count,
        "played": s.played,
        "created": s.added_at,
        "starred": s.starred,
        "userRating": stars(s.rating),
        "albumId": id(s.album_id),
        "artistId": id(s.artist_id),
        "type": "music",
        "mediaType": "song",
        "musicBrainzId": s.musicbrainz.as_deref().unwrap_or(""),
        "sortName": s.sort_title,
        "genres": genre_names(&genres),
        "artists": artist_refs(s.artist_id, s.artist.as_deref()),
        "displayArtist": s.artist.as_deref().unwrap_or(""),
        "albumArtists": artist_refs(s.artist_id, s.artist.as_deref()),
        "displayAlbumArtist": s.artist.as_deref().unwrap_or(""),
    })
}

/// An album as Subsonic's `AlbumID3`.
pub(crate) fn album_json(a: &AlbumRow) -> Value {
    let genres = genre_list(&a.genres);
    json!({
        "id": a.id.to_string(),
        "name": a.title,
        "artist": a.artist,
        "artistId": id(a.artist_id),
        "coverArt": id(a.cover),
        "songCount": a.song_count,
        "duration": a.duration.round() as i64,
        "playCount": a.play_count,
        "played": a.played,
        "created": a.added_at,
        "starred": a.starred,
        "userRating": stars(a.rating).unwrap_or(0),
        "year": a.year,
        "genre": genres.first(),
        "musicBrainzId": a.musicbrainz.as_deref().unwrap_or(""),
        "sortName": a.sort_title,
        "genres": genre_names(&genres),
        "artists": artist_refs(a.artist_id, a.artist.as_deref()),
        "displayArtist": a.artist.as_deref().unwrap_or(""),
        "isCompilation": false,
        "releaseTypes": [],
        "moods": [],
        "recordLabels": [],
    })
}

/// An album as a folder `Child` (`getAlbumList`, `getMusicDirectory`, `search2`).
fn album_child(a: &AlbumRow) -> Value {
    let genres = genre_list(&a.genres);
    json!({
        "id": a.id.to_string(),
        "parent": id(a.artist_id),
        "isDir": true,
        "title": a.title,
        "name": a.title,
        "album": a.title,
        "artist": a.artist,
        "year": a.year,
        "genre": genres.first(),
        "coverArt": id(a.cover),
        "duration": a.duration.round() as i64,
        "songCount": a.song_count,
        "playCount": a.play_count,
        "created": a.added_at,
        "starred": a.starred,
        "userRating": stars(a.rating),
        "albumId": a.id.to_string(),
        "artistId": id(a.artist_id),
    })
}

/// An artist as `ArtistID3` (`id3`) or as the folder form `Artist`.
fn artist_json(a: &ArtistRow, id3: bool) -> Value {
    if !id3 {
        return json!({
            "id": a.id.to_string(),
            "name": a.title,
            "starred": a.starred,
            "userRating": stars(a.rating),
        });
    }
    json!({
        "id": a.id.to_string(),
        "name": a.title,
        "coverArt": id(a.cover),
        "albumCount": a.album_count,
        "starred": a.starred,
        "userRating": stars(a.rating),
        "musicBrainzId": a.musicbrainz.as_deref().unwrap_or(""),
        "sortName": a.sort_title,
    })
}

fn values<T>(rows: &[T], to: impl Fn(&T) -> Value) -> Value {
    rows.iter().map(to).collect()
}

/// The songs `ids` stand for that the person can see, in that order.
pub(crate) async fn songs_by_ids(
    state: &AppState,
    user: &CurrentUser,
    ids: &[i64],
) -> Result<Vec<SongRow>, Fail> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let list: Vec<String> = ids.iter().map(i64::to_string).collect();
    let rows: Vec<SongRow> = fetch(
        state,
        &song_sql(user, &format!("AND i.id IN ({})", list.join(","))),
        vec![],
    )
    .await?;
    Ok(ids
        .iter()
        .filter_map(|id| rows.iter().find(|r| r.id == *id).cloned())
        .collect())
}

/// One song the person can see; code 70 otherwise.
pub(crate) async fn one_song(
    state: &AppState,
    user: &CurrentUser,
    id: i64,
) -> Result<SongRow, Fail> {
    fetch(state, &song_sql(user, "AND i.id = ?1"), vec![Bind::Int(id)])
        .await?
        .pop()
        .ok_or_else(Fail::not_found)
}

async fn one_album(state: &AppState, user: &CurrentUser, id: i64) -> Result<AlbumRow, Fail> {
    fetch(
        state,
        &album_sql(user, "AND i.id = ?1"),
        vec![Bind::Int(id)],
    )
    .await?
    .pop()
    .ok_or_else(Fail::not_found)
}

async fn one_artist(state: &AppState, user: &CurrentUser, id: i64) -> Result<ArtistRow, Fail> {
    fetch(
        state,
        &artist_sql(user, "AND i.id = ?1"),
        vec![Bind::Int(id)],
    )
    .await?
    .pop()
    .ok_or_else(Fail::not_found)
}

const SONG_ORDER: &str = "ORDER BY i.index_number IS NULL, i.index_number, i.sort_title, i.id";
const ALBUM_ORDER: &str = "ORDER BY i.year IS NULL, i.year, i.sort_title, i.id";

async fn album_songs(
    state: &AppState,
    user: &CurrentUser,
    album: i64,
) -> Result<Vec<SongRow>, Fail> {
    fetch(
        state,
        &song_sql(user, &format!("AND i.parent_id = ?1 {SONG_ORDER}")),
        vec![Bind::Int(album)],
    )
    .await
}

async fn artist_albums(
    state: &AppState,
    user: &CurrentUser,
    artist: i64,
) -> Result<Vec<AlbumRow>, Fail> {
    fetch(
        state,
        &album_sql(user, &format!("AND i.parent_id = ?1 {ALBUM_ORDER}")),
        vec![Bind::Int(artist)],
    )
    .await
}

// ---- Methods ----

pub(crate) async fn scan_status(state: &AppState, user: &CurrentUser) -> Reply {
    let libraries: Vec<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT id FROM libraries l WHERE kind = 'music' AND {}",
        library_access("l.id", user)
    )))
    .fetch_all(&state.db)
    .await?;
    let count: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT count(*) FROM items i WHERE i.kind = 'track' AND {}",
        music("i", user)
    )))
    .fetch_one(&state.db)
    .await?;
    let scanning = libraries.iter().any(|id| state.scanner.is_scanning(*id));
    Ok(json!({ "scanStatus": { "scanning": scanning, "count": count } }))
}

pub(crate) async fn music_folders(state: &AppState, user: &CurrentUser) -> Reply {
    let rows: Vec<(i64, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT id, name FROM libraries l WHERE kind = 'music' AND {}
         ORDER BY name COLLATE NOCASE, id",
        library_access("l.id", user)
    )))
    .fetch_all(&state.db)
    .await?;
    let folders: Vec<Value> = rows
        .into_iter()
        .map(|(id, name)| json!({ "id": id, "name": name }))
        .collect();
    Ok(json!({ "musicFolders": { "musicFolder": folders } }))
}

/// The letter an artist is filed under: the first of its sort name, `#` for anything else.
fn index_letter(sort_title: &str) -> String {
    match sort_title.chars().next() {
        Some(c) if c.is_alphabetic() => c.to_uppercase().collect(),
        _ => "#".into(),
    }
}

/// `getArtists` (`id3`) and `getIndexes`.
pub(crate) async fn artists(
    state: &AppState,
    user: &CurrentUser,
    params: &Params,
    id3: bool,
) -> Reply {
    let rows: Vec<ArtistRow> = fetch(
        state,
        &artist_sql(
            user,
            &format!("{} ORDER BY i.sort_title, i.id", folder("i", params)?),
        ),
        vec![],
    )
    .await?;
    let mut index: Vec<(String, Vec<Value>)> = Vec::new();
    for row in &rows {
        let letter = index_letter(&row.sort_title);
        let entry = artist_json(row, id3);
        match index.iter_mut().find(|(name, _)| *name == letter) {
            Some((_, artists)) => artists.push(entry),
            None => index.push((letter, vec![entry])),
        }
    }
    let index: Vec<Value> = index
        .into_iter()
        .map(|(name, artists)| json!({ "name": name, "artist": artists }))
        .collect();
    Ok(if id3 {
        json!({ "artists": { "ignoredArticles": IGNORED_ARTICLES, "index": index } })
    } else {
        json!({ "indexes": {
            "lastModified": crate::sync::now_ms(),
            "ignoredArticles": IGNORED_ARTICLES,
            "index": index,
        } })
    })
}

pub(crate) async fn artist(state: &AppState, user: &CurrentUser, params: &Params) -> Reply {
    let id = params.id("id")?;
    let artist = one_artist(state, user, id).await?;
    let albums = artist_albums(state, user, id).await?;
    let mut out = artist_json(&artist, true);
    out["album"] = values(&albums, album_json);
    Ok(json!({ "artist": out }))
}

pub(crate) async fn album(state: &AppState, user: &CurrentUser, params: &Params) -> Reply {
    let id = params.id("id")?;
    let album = one_album(state, user, id).await?;
    let songs = album_songs(state, user, id).await?;
    let mut out = album_json(&album);
    out["song"] = values(&songs, song_json);
    Ok(json!({ "album": out }))
}

pub(crate) async fn song(state: &AppState, user: &CurrentUser, params: &Params) -> Reply {
    let song = one_song(state, user, params.id("id")?).await?;
    Ok(json!({ "song": song_json(&song) }))
}

/// An artist's albums, or an album's songs, as a folder.
pub(crate) async fn directory(state: &AppState, user: &CurrentUser, params: &Params) -> Reply {
    let id = params.id("id")?;
    let kind: Option<String> = sqlx::query_scalar("SELECT kind FROM items WHERE id = ?")
        .bind(id)
        .fetch_optional(&state.db)
        .await?;
    let directory = match kind.as_deref() {
        Some("artist") => {
            let artist = one_artist(state, user, id).await?;
            let albums = artist_albums(state, user, id).await?;
            json!({
                "id": id.to_string(),
                "name": artist.title,
                "starred": artist.starred,
                "userRating": stars(artist.rating),
                "child": values(&albums, album_child),
            })
        }
        Some("album") => {
            let album = one_album(state, user, id).await?;
            let songs = album_songs(state, user, id).await?;
            json!({
                "id": id.to_string(),
                "parent": self::id(album.artist_id),
                "name": album.title,
                "starred": album.starred,
                "userRating": stars(album.rating),
                "playCount": album.play_count,
                "child": values(&songs, song_json),
            })
        }
        _ => return Err(Fail::not_found()),
    };
    Ok(json!({ "directory": directory }))
}

pub(crate) async fn genres(state: &AppState, user: &CurrentUser) -> Reply {
    let rows: Vec<(String, i64, i64)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT g.value, count(DISTINCT i.id), count(DISTINCT i.parent_id)
         FROM items i, json_each({MUSIC_GENRES}) g
         WHERE i.kind = 'track' AND {}
         GROUP BY g.value ORDER BY g.value COLLATE NOCASE",
        music("i", user)
    )))
    .fetch_all(&state.db)
    .await?;
    let genres: Vec<Value> = rows
        .into_iter()
        .map(|(name, songs, albums)| json!({ "value": name, "songCount": songs, "albumCount": albums }))
        .collect();
    Ok(json!({ "genres": { "genre": genres } }))
}

/// `getArtistInfo` and `getArtistInfo2` (`key`): what Lithium knows, no similar artists.
pub(crate) async fn artist_info(
    state: &AppState,
    user: &CurrentUser,
    params: &Params,
    key: &str,
) -> Reply {
    let artist = one_artist(state, user, params.id("id")?).await?;
    let mut out = serde_json::Map::new();
    out.insert(
        key.into(),
        json!({ "biography": artist.overview, "musicBrainzId": artist.musicbrainz }),
    );
    Ok(Value::Object(out))
}

pub(crate) async fn album_info(state: &AppState, user: &CurrentUser, params: &Params) -> Reply {
    let album = one_album(state, user, params.id("id")?).await?;
    Ok(json!({ "albumInfo": { "notes": album.overview, "musicBrainzId": album.musicbrainz } }))
}

/// SQL condition: item `i` (or its inherited genres) has `genre` (bound as `?n`), any case.
fn has_genre(n: usize) -> String {
    format!("EXISTS (SELECT 1 FROM json_each({MUSIC_GENRES}) g WHERE lower(g.value) = lower(?{n}))")
}

/// `getAlbumList2` (`id3`) and `getAlbumList`.
pub(crate) async fn album_list(
    state: &AppState,
    user: &CurrentUser,
    params: &Params,
    id3: bool,
) -> Reply {
    let kind = params.required("type")?;
    let size = params.count("size", 10)?;
    let offset = params.offset("offset")?;
    let u = user.user.id;
    let played = format!(
        "EXISTS (SELECT 1 FROM items t JOIN user_item_state s ON s.item_id = t.id
         WHERE t.parent_id = i.id AND s.user_id = {u} AND s.play_count > 0)"
    );
    let mut binds = vec![Bind::Int(size), Bind::Int(offset)];
    let (filter, order) = match kind {
        "random" => (String::new(), "random()".to_owned()),
        "newest" => (String::new(), "i.added_at DESC, i.id DESC".into()),
        "frequent" => (format!("AND {played}"), "play_count DESC, i.id".into()),
        "recent" => (format!("AND {played}"), "played DESC, i.id".into()),
        "alphabeticalByName" => (String::new(), "i.sort_title, i.id".into()),
        "alphabeticalByArtist" => (
            String::new(),
            "ar.sort_title, i.year IS NULL, i.year, i.sort_title, i.id".into(),
        ),
        "starred" => (
            format!("AND ({}) IS NOT NULL", album_starred(user)),
            "starred DESC, i.id".into(),
        ),
        "highest" => (
            format!("AND {} > 0", rating(user)),
            "rating DESC, i.sort_title, i.id".into(),
        ),
        "byYear" => {
            let from = params.int("fromYear")?;
            let to = params.int("toYear")?;
            let (Some(from), Some(to)) = (from, to) else {
                return Err(Fail::new(
                    MISSING,
                    "Required parameter is missing: fromYear and toYear",
                ));
            };
            let order = if from <= to { "ASC" } else { "DESC" };
            (
                format!("AND i.year BETWEEN {} AND {}", from.min(to), from.max(to)),
                format!("i.year {order}, i.sort_title, i.id"),
            )
        }
        "byGenre" => {
            binds.push(Bind::Text(params.required("genre")?.to_owned()));
            (format!("AND {}", has_genre(3)), "i.sort_title, i.id".into())
        }
        other => {
            return Err(Fail::new(
                super::GENERIC,
                format!("Unknown list type: {other}"),
            ));
        }
    };
    let rows: Vec<AlbumRow> = fetch(
        state,
        &album_sql(
            user,
            &format!(
                "{filter}{} ORDER BY {order} LIMIT ?1 OFFSET ?2",
                folder("i", params)?
            ),
        ),
        binds,
    )
    .await?;
    Ok(if id3 {
        json!({ "albumList2": { "album": values(&rows, album_json) } })
    } else {
        json!({ "albumList": { "album": values(&rows, album_child) } })
    })
}

pub(crate) async fn random_songs(state: &AppState, user: &CurrentUser, params: &Params) -> Reply {
    let mut binds = vec![Bind::Int(params.count("size", 10)?)];
    let mut filter = folder("i", params)?;
    if let Some(genre) = params.get("genre").filter(|g| !g.is_empty()) {
        binds.push(Bind::Text(genre.to_owned()));
        filter.push_str(&format!(" AND {}", has_genre(2)));
    }
    if let Some(from) = params.int("fromYear")? {
        filter.push_str(&format!(" AND coalesce(i.year, al.year) >= {from}"));
    }
    if let Some(to) = params.int("toYear")? {
        filter.push_str(&format!(" AND coalesce(i.year, al.year) <= {to}"));
    }
    let rows: Vec<SongRow> = fetch(
        state,
        &song_sql(user, &format!("{filter} ORDER BY random() LIMIT ?1")),
        binds,
    )
    .await?;
    Ok(json!({ "randomSongs": { "song": values(&rows, song_json) } }))
}

pub(crate) async fn songs_by_genre(state: &AppState, user: &CurrentUser, params: &Params) -> Reply {
    let binds = vec![
        Bind::Text(params.required("genre")?.to_owned()),
        Bind::Int(params.count("count", 10)?),
        Bind::Int(params.offset("offset")?),
    ];
    let rows: Vec<SongRow> = fetch(
        state,
        &song_sql(
            user,
            &format!(
                "AND {}{} ORDER BY ar.sort_title, al.sort_title, i.index_number, i.id LIMIT ?2 OFFSET ?3",
                has_genre(1),
                folder("i", params)?
            ),
        ),
        binds,
    )
    .await?;
    Ok(json!({ "songsByGenre": { "song": values(&rows, song_json) } }))
}

/// `getStarred2` (`id3`) and `getStarred`.
pub(crate) async fn starred(
    state: &AppState,
    user: &CurrentUser,
    params: &Params,
    id3: bool,
) -> Reply {
    let folder = folder("i", params)?;
    let artists: Vec<ArtistRow> = fetch(
        state,
        &artist_sql(
            user,
            &format!(
                "AND ({}) IS NOT NULL{folder} ORDER BY i.sort_title",
                artist_starred(user)
            ),
        ),
        vec![],
    )
    .await?;
    let albums: Vec<AlbumRow> = fetch(
        state,
        &album_sql(
            user,
            &format!(
                "AND ({}) IS NOT NULL{folder} ORDER BY i.sort_title",
                album_starred(user)
            ),
        ),
        vec![],
    )
    .await?;
    let songs: Vec<SongRow> = fetch(
        state,
        &song_sql(
            user,
            &format!(
                "AND EXISTS (SELECT 1 FROM playlist_items e WHERE e.playlist_id = {} AND e.item_id = i.id){folder}
                 ORDER BY starred DESC, i.id",
                favorites(user)
            ),
        ),
        vec![],
    )
    .await?;
    let body = json!({
        "artist": values(&artists, |a| artist_json(a, id3)),
        "album": if id3 { values(&albums, album_json) } else { values(&albums, album_child) },
        "song": values(&songs, song_json),
    });
    Ok(if id3 {
        json!({ "starred2": body })
    } else {
        json!({ "starred": body })
    })
}

/// A search's words: trimmed, lowercase, without the quotes some clients put around them
/// (Symfonium asks for `""` to list everything).
fn search_words(query: &str) -> String {
    query.trim().trim_matches('"').trim().to_lowercase()
}

/// `search3` (`id3`) and `search2`. An empty query lists everything, page by page.
pub(crate) async fn search(
    state: &AppState,
    user: &CurrentUser,
    params: &Params,
    id3: bool,
) -> Reply {
    let words = search_words(params.get("query").unwrap_or(""));
    let folder = folder("i", params)?;
    // ?1 the words, ?2 the page size, ?3 the offset.
    let order = if words.is_empty() {
        "ORDER BY i.sort_title, i.id LIMIT ?2 OFFSET ?3"
    } else {
        "ORDER BY instr(lower(i.title), ?1) != 1, i.sort_title, i.id LIMIT ?2 OFFSET ?3"
    };
    let binds = |count: i64, offset: i64| {
        vec![
            Bind::Text(words.clone()),
            Bind::Int(count),
            Bind::Int(offset),
        ]
    };
    let found = |column: &str| format!("instr(lower({column}), ?1) > 0");
    let (artist_count, album_count, song_count) = (
        params.count("artistCount", 20)?,
        params.count("albumCount", 20)?,
        params.count("songCount", 20)?,
    );
    let artists: Vec<ArtistRow> = if artist_count == 0 {
        Vec::new()
    } else {
        fetch(
            state,
            &artist_sql(user, &format!("AND {}{folder} {order}", found("i.title"))),
            binds(artist_count, params.offset("artistOffset")?),
        )
        .await?
    };
    let albums: Vec<AlbumRow> = if album_count == 0 {
        Vec::new()
    } else {
        fetch(
            state,
            &album_sql(
                user,
                &format!(
                    "AND ({} OR {}){folder} {order}",
                    found("i.title"),
                    found("ar.title")
                ),
            ),
            binds(album_count, params.offset("albumOffset")?),
        )
        .await?
    };
    let songs: Vec<SongRow> = if song_count == 0 {
        Vec::new()
    } else {
        fetch(
            state,
            &song_sql(
                user,
                &format!(
                    "AND ({} OR {} OR {}){folder} {order}",
                    found("i.title"),
                    found("al.title"),
                    found("ar.title")
                ),
            ),
            binds(song_count, params.offset("songOffset")?),
        )
        .await?
    };
    let body = json!({
        "artist": values(&artists, |a| artist_json(a, id3)),
        "album": if id3 { values(&albums, album_json) } else { values(&albums, album_child) },
        "song": values(&songs, song_json),
    });
    Ok(if id3 {
        json!({ "searchResult3": body })
    } else {
        json!({ "searchResult2": body })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn letters_stars_and_words() {
        assert_eq!(index_letter("beatles"), "B");
        assert_eq!(index_letter("émilie simon"), "É");
        assert_eq!(index_letter("2pac"), "#");
        assert_eq!(index_letter(""), "#");
        assert_eq!(stars(Some(10.0)), Some(5));
        assert_eq!(stars(Some(2.0)), Some(1));
        assert_eq!(stars(Some(0.0)), None);
        assert_eq!(stars(None), None);
        assert_eq!(search_words(" \"\" "), "");
        assert_eq!(search_words("Daft PUNK"), "daft punk");
        assert_eq!(content_type("flac"), "audio/flac");
        assert_eq!(suffix("/m/a/01 Song.MP3"), "mp3");
    }
}
