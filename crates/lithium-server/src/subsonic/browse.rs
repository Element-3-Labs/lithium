//! Browsing, lists and search: artists, albums and songs of the music libraries the person can
//! see, as Subsonic's `ArtistID3`, `AlbumID3` and `Child` (and their older folder forms).

use serde_json::{Value, json};

use super::{Fail, MISSING, Params, Reply};
use crate::AppState;
use crate::api::items::MUSIC_GENRES;
use crate::auth::CurrentUser;
use crate::library::library_access;
use crate::music_api::{
    AlbumRow, ArtistRow, Bind, SongRow, album_songs, album_sql, album_starred, artist_albums,
    artist_sql, artist_starred, content_type, favorites, fetch, has_genre, music, one_album,
    one_artist, one_song, rating, song_sql, suffix,
};

/// Articles `sort_title` leaves out when it sorts (`library::parse::sort_title`).
const IGNORED_ARTICLES: &str = "The A An";

/// `AND` the library of `i` is `musicFolderId`, when given.
fn folder(i: &str, params: &Params) -> Result<String, Fail> {
    Ok(params
        .int("musicFolderId")?
        .map(|id| format!(" AND {i}.library_id = {id}"))
        .unwrap_or_default())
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
        // OpenSubsonic: the apps level the volume themselves (peaks are linear).
        "replayGain": s.track_gain.map(|track| json!({
            "trackGain": track,
            "albumGain": s.album_gain,
            "trackPeak": s.track_peak.map(linear),
            "albumPeak": s.album_peak.map(linear),
        })),
    })
}

/// A peak in dB as a linear sample value (1.0 = full scale).
fn linear(db: f64) -> f64 {
    (10f64.powf(db / 20.0) * 10_000.0).round() / 10_000.0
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
