//! What the APIs for third-party music apps (`crate::subsonic`, `crate::jellyfin`) share: the
//! music a person can see, as rows of songs, albums and artists with their probe info and the
//! person's plays, stars and ratings; and songs converted by FFmpeg ([`convert`]).

pub(crate) mod convert;
pub(crate) mod password;

use axum::extract::State;
use sqlx::sqlite::SqliteRow;

use crate::AppState;
use crate::api::items::MUSIC_GENRES;
use crate::api::playlists as lists;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiPath};
use crate::library::{ItemKind, item_visible};

/// A value bound to a numbered parameter (`?1`, `?2`…).
#[derive(Clone)]
pub(crate) enum Bind {
    Int(i64),
    Text(String),
}

pub(crate) async fn fetch<T>(
    state: &AppState,
    sql: &str,
    binds: Vec<Bind>,
) -> Result<Vec<T>, ApiError>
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

/// The person's Favorites (stars), as an SQL expression of its id.
pub(crate) fn favorites(user: &CurrentUser) -> String {
    format!(
        "(SELECT id FROM playlists WHERE owner_id = {} AND kind = 'favorites')",
        user.user.id
    )
}

/// SQL condition: item `x` has a picture of its own (not a drawn cover).
pub(crate) fn picture(x: &str) -> String {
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

pub(crate) fn rating(user: &CurrentUser) -> String {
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
    /// Volume leveling (dB) and true peaks (dBTP), once measured ([`crate::loudness`]).
    #[sqlx(default)]
    pub track_gain: Option<f64>,
    #[sqlx(default)]
    pub album_gain: Option<f64>,
    #[sqlx(default)]
    pub track_peak: Option<f64>,
    #[sqlx(default)]
    pub album_peak: Option<f64>,
    pub play_count: i64,
    pub played: Option<String>,
    pub starred: Option<String>,
    pub rating: Option<f64>,
}

/// Songs the person can see, `rest` adding conditions (on `i`, the album `al`, the artist `ar`)
/// and the order.
pub(crate) fn song_sql(user: &CurrentUser, rest: &str) -> String {
    let u = user.user.id;
    let track_gain = crate::loudness::gain_sql("f.loudness", "f.loudness_peak");
    let album_gain = crate::loudness::gain_sql("al.album_loudness", "al.album_peak");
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
            {track_gain} AS track_gain, {album_gain} AS album_gain, f.loudness_peak AS track_peak, al.album_peak,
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
pub(crate) fn album_starred(user: &CurrentUser) -> String {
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

pub(crate) fn artist_starred(user: &CurrentUser) -> String {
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

/// The songs `ids` stand for that the person can see, in that order.
pub(crate) async fn songs_by_ids(
    state: &AppState,
    user: &CurrentUser,
    ids: &[i64],
) -> Result<Vec<SongRow>, ApiError> {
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

/// One song the person can see; 404 otherwise.
pub(crate) async fn one_song(
    state: &AppState,
    user: &CurrentUser,
    id: i64,
) -> Result<SongRow, ApiError> {
    fetch(state, &song_sql(user, "AND i.id = ?1"), vec![Bind::Int(id)])
        .await?
        .pop()
        .ok_or(ApiError::NotFound)
}

pub(crate) async fn one_album(
    state: &AppState,
    user: &CurrentUser,
    id: i64,
) -> Result<AlbumRow, ApiError> {
    fetch(
        state,
        &album_sql(user, "AND i.id = ?1"),
        vec![Bind::Int(id)],
    )
    .await?
    .pop()
    .ok_or(ApiError::NotFound)
}

pub(crate) async fn one_artist(
    state: &AppState,
    user: &CurrentUser,
    id: i64,
) -> Result<ArtistRow, ApiError> {
    fetch(
        state,
        &artist_sql(user, "AND i.id = ?1"),
        vec![Bind::Int(id)],
    )
    .await?
    .pop()
    .ok_or(ApiError::NotFound)
}

pub(crate) const SONG_ORDER: &str =
    "ORDER BY i.index_number IS NULL, i.index_number, i.sort_title, i.id";
pub(crate) const ALBUM_ORDER: &str = "ORDER BY i.year IS NULL, i.year, i.sort_title, i.id";

pub(crate) async fn album_songs(
    state: &AppState,
    user: &CurrentUser,
    album: i64,
) -> Result<Vec<SongRow>, ApiError> {
    fetch(
        state,
        &song_sql(user, &format!("AND i.parent_id = ?1 {SONG_ORDER}")),
        vec![Bind::Int(album)],
    )
    .await
}

pub(crate) async fn artist_albums(
    state: &AppState,
    user: &CurrentUser,
    artist: i64,
) -> Result<Vec<AlbumRow>, ApiError> {
    fetch(
        state,
        &album_sql(user, &format!("AND i.parent_id = ?1 {ALBUM_ORDER}")),
        vec![Bind::Int(artist)],
    )
    .await
}

/// SQL condition: item `i` (or its inherited genres) has `genre` (bound as `?n`), any case.
pub(crate) fn has_genre(n: usize) -> String {
    format!("EXISTS (SELECT 1 FROM json_each({MUSIC_GENRES}) g WHERE lower(g.value) = lower(?{n}))")
}

/// Checks every id is music the person can see (an artist, album or track); 404 otherwise.
pub(crate) async fn visible_music(
    state: &AppState,
    user: &CurrentUser,
    ids: &[i64],
) -> Result<(), ApiError> {
    for id in ids {
        let found: Option<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT i.id FROM items i WHERE i.id = ? AND i.kind IN ('artist', 'album', 'track') AND {}",
            music("i", user)
        )))
        .bind(id)
        .fetch_optional(&state.db)
        .await?;
        found.ok_or(ApiError::NotFound)?;
    }
    Ok(())
}

/// Puts songs in the person's Favorites (`on`) or takes them out; an album or an artist, all its
/// songs (it counts as a favorite while they all are). Loved tracks follow.
pub(crate) async fn set_favorite(
    state: &AppState,
    user: &CurrentUser,
    ids: &[i64],
    on: bool,
) -> Result<(), ApiError> {
    visible_music(state, user, ids).await?;
    let songs = lists::leaves(state, user, ids).await?;
    let favorites = lists::builtin_id(state, user.user.id, "favorites").await?;
    let tracks: Vec<i64> = songs.iter().map(|(id, _)| *id).collect();
    crate::scrobble::loved(state, user.user.id, &tracks, on).await?;
    if on {
        lists::append(state, favorites, user.user.id, tracks.iter().copied()).await?;
    } else {
        for id in &tracks {
            sqlx::query("DELETE FROM playlist_items WHERE playlist_id = ? AND item_id = ?")
                .bind(favorites)
                .bind(id)
                .execute(&state.db)
                .await?;
        }
    }
    lists::touch(state, favorites).await?;
    Ok(())
}

/// A playlist as the person sees it, and its songs (smart playlists filled now).
pub(crate) async fn read_playlist(
    state: &AppState,
    user: &CurrentUser,
    id: i64,
) -> Result<(lists::Playlist, Vec<SongRow>), ApiError> {
    let axum::Json(playlist) = lists::get(State(state.clone()), user.clone(), ApiPath(id)).await?;
    let ids: Vec<i64> = playlist
        .entries
        .iter()
        .filter(|e| e.item.kind == ItemKind::Track)
        .map(|e| e.item.id)
        .collect();
    let songs = songs_by_ids(state, user, &ids).await?;
    Ok((playlist, songs))
}
