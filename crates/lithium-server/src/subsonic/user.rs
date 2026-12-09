//! The person's own music data: stars (their Favorites), ratings, plays, playlists, the saved
//! play queue, and their rights. Playlist changes go through the playlist API's own handlers,
//! so roles, validation and sync apply as in Lithium.

use axum::extract::State;
use serde_json::{Value, json};

use super::browse::{self, SongRow, song_json};
use super::{Fail, GENERIC, MISSING, NOT_ALLOWED, Params, Reply};
use crate::AppState;
use crate::api::playlists::{self as lists, AddItems, Entries, NewPlaylist, PlaylistUpdate};
use crate::auth::{CurrentUser, NOW};
use crate::error::{ApiJson, ApiPath};
use crate::library::ItemKind;

/// Most songs a saved play queue holds.
const MAX_QUEUE: usize = 5000;

/// Checks every id is music the person can see; code 70 otherwise.
async fn visible_music(state: &AppState, user: &CurrentUser, ids: &[i64]) -> Result<(), Fail> {
    for id in ids {
        let found: Option<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT i.id FROM items i WHERE i.id = ? AND i.kind IN ('artist', 'album', 'track') AND {}",
            browse::music("i", user)
        )))
        .bind(id)
        .fetch_optional(&state.db)
        .await?;
        found.ok_or_else(Fail::not_found)?;
    }
    Ok(())
}

/// `star` (`on`) and `unstar`: songs go in or out of the person's Favorites; an album or an
/// artist, all its songs (it counts as starred while they all are).
pub(crate) async fn star(state: &AppState, user: &CurrentUser, params: &Params, on: bool) -> Reply {
    let mut ids = params.ids("id")?;
    ids.extend(params.ids("albumId")?);
    ids.extend(params.ids("artistId")?);
    if ids.is_empty() {
        return Err(Fail::new(MISSING, "Required parameter is missing: id"));
    }
    visible_music(state, user, &ids).await?;
    let songs = lists::leaves(state, user, &ids).await?;
    let favorites = lists::builtin_id(state, user.user.id, "favorites").await?;
    let tracks: Vec<i64> = songs.iter().map(|(id, _)| *id).collect();
    crate::scrobble::loved(state, user.user.id, &tracks, on).await?;
    if on {
        lists::append(
            state,
            favorites,
            user.user.id,
            songs.iter().map(|(id, _)| *id),
        )
        .await?;
    } else {
        for (id, _) in &songs {
            sqlx::query("DELETE FROM playlist_items WHERE playlist_id = ? AND item_id = ?")
                .bind(favorites)
                .bind(id)
                .execute(&state.db)
                .await?;
        }
    }
    lists::touch(state, favorites).await?;
    Ok(json!({}))
}

/// The person's 1–5 rating of a song, album or artist (stored as 2–10); 0 removes it.
pub(crate) async fn set_rating(state: &AppState, user: &CurrentUser, params: &Params) -> Reply {
    let id = params.id("id")?;
    let rating = params
        .int("rating")?
        .ok_or_else(|| Fail::new(MISSING, "Required parameter is missing: rating"))?;
    if !(0..=5).contains(&rating) {
        return Err(Fail::new(GENERIC, "rating must be 0 to 5"));
    }
    visible_music(state, user, &[id]).await?;
    if rating == 0 {
        sqlx::query("DELETE FROM user_ratings WHERE user_id = ? AND item_id = ?")
            .bind(user.user.id)
            .bind(id)
            .execute(&state.db)
            .await?;
    } else {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "INSERT INTO user_ratings (user_id, item_id, rating, rated_at) VALUES (?1, ?2, ?3, {NOW})
             ON CONFLICT (user_id, item_id) DO UPDATE SET rating = ?3, rated_at = {NOW}"
        )))
        .bind(user.user.id)
        .bind(id)
        .bind((rating * 2) as f64)
        .execute(&state.db)
        .await?;
    }
    Ok(json!({}))
}

/// A finished play of each song (`submission`, the default); "now playing" reports are
/// accepted and not kept. A `time` (ms since 1970) records the play at that time.
pub(crate) async fn scrobble(state: &AppState, user: &CurrentUser, params: &Params) -> Reply {
    let ids = params.ids("id")?;
    if ids.is_empty() {
        return Err(Fail::new(MISSING, "Required parameter is missing: id"));
    }
    if params.flag("submission") == Some(false) {
        for id in &ids {
            browse::one_song(state, user, *id).await?;
            crate::scrobble::now_playing(state, user.user.id, *id);
        }
        return Ok(json!({}));
    }
    let times = params.all("time");
    for (n, id) in ids.iter().enumerate() {
        let song = browse::one_song(state, user, *id).await?;
        let length = song.duration.filter(|d| *d > 0.0).unwrap_or(1.0);
        let at = times
            .get(n)
            .and_then(|t| t.parse::<i64>().ok())
            .and_then(chrono::DateTime::from_timestamp_millis);
        match at {
            Some(at) => {
                let body = crate::api::playback::Progress {
                    position: length,
                    duration: length,
                    played_at: Some(at.to_rfc3339()),
                    played_seconds: Some(length),
                };
                crate::api::playback::record_offline(
                    state,
                    &user.user,
                    *id,
                    &body,
                    &at.to_rfc3339(),
                )
                .await?;
            }
            None => {
                crate::api::playback::record_progress(state, &user.user, *id, length, length)
                    .await?;
            }
        }
    }
    Ok(json!({}))
}

/// A playlist as the person sees it, and its songs (smart playlists filled now).
async fn read_playlist(
    state: &AppState,
    user: &CurrentUser,
    id: i64,
) -> Result<(lists::Playlist, Vec<SongRow>), Fail> {
    let axum::Json(playlist) = lists::get(State(state.clone()), user.clone(), ApiPath(id)).await?;
    let ids: Vec<i64> = playlist
        .entries
        .iter()
        .filter(|e| e.item.kind == ItemKind::Track)
        .map(|e| e.item.id)
        .collect();
    let songs = browse::songs_by_ids(state, user, &ids).await?;
    Ok((playlist, songs))
}

/// Subsonic's `Playlist`, with its songs as `entry` when `entries`.
async fn playlist_json(
    state: &AppState,
    playlist: &lists::Playlist,
    songs: &[SongRow],
    entries: bool,
) -> Result<Value, Fail> {
    let summary = &playlist.summary;
    let (created, owner): (String, String) = sqlx::query_as(
        "SELECT p.created_at, u.username FROM playlists p JOIN users u ON u.id = p.owner_id WHERE p.id = ?",
    )
    .bind(summary.id)
    .fetch_one(&state.db)
    .await?;
    let editable =
        summary.kind != "smart" && ["edit", "manage", "owner"].contains(&summary.role.as_str());
    let mut out = json!({
        "id": summary.id.to_string(),
        "name": summary.name,
        "comment": summary.description,
        "owner": owner,
        "public": playlist.members.len() > 1,
        "songCount": songs.len(),
        "duration": songs.iter().filter_map(|s| s.duration).sum::<f64>().round() as i64,
        "created": created,
        "changed": summary.updated_at,
        "coverArt": songs.iter().find_map(|s| s.cover).map(|c| c.to_string()),
        "readonly": !editable,
    });
    if entries {
        out["entry"] = songs.iter().map(song_json).collect();
    }
    Ok(out)
}

/// Playlists that take music (all of the person's and the ones shared with them).
pub(crate) async fn playlists(state: &AppState, user: &CurrentUser) -> Reply {
    let axum::Json(summaries) = lists::list(State(state.clone()), user.clone()).await?;
    let mut out = Vec::new();
    // shortcut: one read per playlist (smart ones fill as read); fine for a person's few dozen.
    for summary in summaries {
        let music = summary
            .allowed_kinds
            .as_ref()
            .is_none_or(|kinds| kinds.iter().any(|k| k == "music"));
        if !music {
            continue;
        }
        let (playlist, songs) = read_playlist(state, user, summary.id).await?;
        out.push(playlist_json(state, &playlist, &songs, false).await?);
    }
    Ok(json!({ "playlists": { "playlist": out } }))
}

pub(crate) async fn playlist(state: &AppState, user: &CurrentUser, id: i64) -> Reply {
    let (playlist, songs) = read_playlist(state, user, id).await?;
    Ok(json!({ "playlist": playlist_json(state, &playlist, &songs, true).await? }))
}

/// Takes out the songs at `indexes` of the playlist as the person sees it.
async fn remove_at(
    state: &AppState,
    user: &CurrentUser,
    id: i64,
    indexes: &[usize],
) -> Result<(), Fail> {
    if indexes.is_empty() {
        return Ok(());
    }
    let (playlist, songs) = read_playlist(state, user, id).await?;
    let entry_ids: Vec<i64> = indexes
        .iter()
        .filter_map(|n| songs.get(*n))
        .filter_map(|song| playlist.entries.iter().find(|e| e.item.id == song.id))
        .map(|e| e.entry_id)
        .collect();
    lists::remove_items(
        State(state.clone()),
        user.clone(),
        ApiPath(id),
        ApiJson(Entries { entry_ids }),
    )
    .await?;
    Ok(())
}

async fn add(state: &AppState, user: &CurrentUser, id: i64, songs: Vec<i64>) -> Result<(), Fail> {
    if songs.is_empty() {
        return Ok(());
    }
    let _added = lists::add_items(
        State(state.clone()),
        user.clone(),
        ApiPath(id),
        ApiJson(AddItems { item_ids: songs }),
    )
    .await?;
    Ok(())
}

/// A new music playlist (`name`) with `songId`s, or, with `playlistId`, that playlist's songs
/// replaced by them.
pub(crate) async fn create_playlist(
    state: &AppState,
    user: &CurrentUser,
    params: &Params,
) -> Reply {
    let songs = params.ids("songId")?;
    let id = match params.int("playlistId")? {
        Some(id) => {
            let (_, current) = read_playlist(state, user, id).await?;
            remove_at(state, user, id, &(0..current.len()).collect::<Vec<_>>()).await?;
            id
        }
        None => {
            let input = NewPlaylist {
                name: params.required("name")?.to_owned(),
                description: None,
                allowed_kinds: Some(vec!["music".into()]),
                rules: None,
            };
            let (_, axum::Json(summary)) =
                lists::create(State(state.clone()), user.clone(), ApiJson(input)).await?;
            summary.id
        }
    };
    add(state, user, id, songs).await?;
    playlist(state, user, id).await
}

pub(crate) async fn update_playlist(
    state: &AppState,
    user: &CurrentUser,
    params: &Params,
) -> Reply {
    let id = params.id("playlistId")?;
    let (name, comment) = (params.get("name"), params.get("comment"));
    if name.is_some() || comment.is_some() {
        let input = PlaylistUpdate {
            name: name.map(str::to_owned),
            description: comment.map(str::to_owned),
            allowed_kinds: None,
            any_kind: false,
            rules: None,
        };
        let _summary = lists::update(
            State(state.clone()),
            user.clone(),
            ApiPath(id),
            ApiJson(input),
        )
        .await?;
    }
    let indexes: Result<Vec<usize>, Fail> = params
        .all("songIndexToRemove")
        .into_iter()
        .map(|n| {
            n.parse()
                .map_err(|_| Fail::new(GENERIC, "songIndexToRemove must be a number"))
        })
        .collect();
    remove_at(state, user, id, &indexes?).await?;
    add(state, user, id, params.ids("songIdToAdd")?).await?;
    Ok(json!({}))
}

pub(crate) async fn delete_playlist(
    state: &AppState,
    user: &CurrentUser,
    params: &Params,
) -> Reply {
    lists::delete(
        State(state.clone()),
        user.clone(),
        ApiPath(params.id("id")?),
    )
    .await?;
    Ok(json!({}))
}

pub(crate) async fn play_queue(state: &AppState, user: &CurrentUser) -> Reply {
    let row: Option<(String, Option<i64>, i64, String, String)> = sqlx::query_as(
        "SELECT items, current, position, changed_at, changed_by FROM subsonic_queues WHERE user_id = ?",
    )
    .bind(user.user.id)
    .fetch_optional(&state.db)
    .await?;
    let Some((items, current, position, changed, changed_by)) = row else {
        return Ok(json!({}));
    };
    let ids: Vec<i64> = serde_json::from_str(&items).unwrap_or_default();
    let songs = browse::songs_by_ids(state, user, &ids).await?;
    Ok(json!({ "playQueue": {
        "current": current.map(|c| c.to_string()),
        "position": position,
        "username": user.user.username,
        "changed": changed,
        "changedBy": changed_by,
        "entry": songs.iter().map(song_json).collect::<Vec<_>>(),
    } }))
}

/// Keeps the person's play queue (`id`s, the `current` one and the `position` in it, in ms); no
/// ids clears it.
pub(crate) async fn save_play_queue(
    state: &AppState,
    user: &CurrentUser,
    params: &Params,
) -> Reply {
    let ids = params.ids("id")?;
    if ids.is_empty() {
        sqlx::query("DELETE FROM subsonic_queues WHERE user_id = ?")
            .bind(user.user.id)
            .execute(&state.db)
            .await?;
        return Ok(json!({}));
    }
    if ids.len() > MAX_QUEUE {
        return Err(Fail::new(
            GENERIC,
            format!("A play queue holds at most {MAX_QUEUE} songs"),
        ));
    }
    let client: String = params.get("c").unwrap_or("").chars().take(100).collect();
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO subsonic_queues (user_id, items, current, position, changed_at, changed_by)
         VALUES (?1, ?2, ?3, ?4, {NOW}, ?5)
         ON CONFLICT (user_id) DO UPDATE SET items = ?2, current = ?3, position = ?4,
            changed_at = {NOW}, changed_by = ?5"
    )))
    .bind(user.user.id)
    .bind(serde_json::to_string(&ids).map_err(anyhow::Error::from)?)
    .bind(params.int("current")?)
    .bind(params.int("position")?.unwrap_or(0).max(0))
    .bind(client)
    .execute(&state.db)
    .await?;
    Ok(json!({}))
}

/// The person's own account and rights; others' are not shown.
pub(crate) async fn get_user(state: &AppState, user: &CurrentUser, params: &Params) -> Reply {
    if params.required("username")? != user.user.username {
        return Err(Fail::new(NOT_ALLOWED, "Only your own account can be read"));
    }
    let folders: Vec<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT id FROM libraries l WHERE kind = 'music' AND {} ORDER BY id",
        crate::library::library_access("l.id", user)
    )))
    .fetch_all(&state.db)
    .await?;
    Ok(json!({ "user": {
        "username": user.user.username,
        "email": user.user.email,
        "scrobblingEnabled": true,
        "adminRole": false,
        "settingsRole": false,
        "downloadRole": user.user.can_download,
        "uploadRole": false,
        "playlistRole": true,
        "coverArtRole": false,
        "commentRole": false,
        "podcastRole": false,
        "streamRole": true,
        "jukeboxRole": false,
        "shareRole": false,
        "videoConversionRole": false,
        "folder": folders,
    } }))
}
