//! The person's own music data: plays, favorites, playlists, and instant mixes. Playlist changes
//! go through the playlist API's own handlers, so roles, validation and sync apply as in Lithium.

use axum::extract::State;
use serde_json::Value;

use super::items::Ctx;
use super::{Kind, Query, field, guid, id_of, page, parse_guid};
use crate::api::playback::{WATCHED_RATIO, record_progress};
use crate::api::playlists::{self as lists, AddItems, Entries, NewPlaylist, PlaylistUpdate};
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::music_api;
use crate::radio::mix::{self, MixRules};

/// Most tracks an instant mix gives.
const MAX_MIX: usize = 100;

/// Which playback report (`/Sessions/Playing`, `…/Progress`, `…/Stopped`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Report {
    Start,
    Progress,
    Stopped,
}

/// A playback report: "now playing" at the start; the position as it goes (before the end, so
/// a play counts once); stopped past 90%, a finished play (counted and scrobbled).
pub(super) async fn playing(c: &Ctx<'_>, body: &Value, report: Report) -> Result<Value, ApiError> {
    let id = field(body, "ItemId")
        .and_then(Value::as_str)
        .ok_or_else(|| ApiError::BadRequest("ItemId is required".into()))?;
    let song = music_api::one_song(c.state, c.user, id_of(id, Kind::Item)?).await?;
    let position = field(body, "PositionTicks")
        .and_then(Value::as_f64)
        .filter(|t| t.is_finite() && *t >= 0.0)
        .map(|t| t / 10_000_000.0);
    let duration = song.duration.filter(|d| *d > 0.0);
    match (report, position, duration) {
        (Report::Start, _, _) => crate::scrobble::now_playing(c.state, c.user.user.id, song.id),
        (Report::Progress, Some(at), Some(length)) if at < length * WATCHED_RATIO => {
            record_progress(c.state, &c.user.user, song.id, at, length).await?;
        }
        (Report::Stopped, Some(at), Some(length)) => {
            record_progress(c.state, &c.user.user, song.id, at.min(length), length).await?;
        }
        _ => {}
    }
    Ok(Value::Null)
}

/// `POST /UserPlayedItems/{id}`: a finished play of the track; its `UserData`.
pub(super) async fn played(c: &Ctx<'_>, id: &str) -> Result<Value, ApiError> {
    let song = music_api::one_song(c.state, c.user, id_of(id, Kind::Item)?).await?;
    let length = song.duration.filter(|d| *d > 0.0).unwrap_or(1.0);
    record_progress(c.state, &c.user.user, song.id, length, length).await?;
    Ok(c.item(id).await?["UserData"].take())
}

/// `POST`/`DELETE /UserFavoriteItems/{id}`: in or out of the person's Favorites (an album or
/// an artist: all its tracks); its `UserData`.
pub(super) async fn favorite(c: &Ctx<'_>, id: &str, on: bool) -> Result<Value, ApiError> {
    music_api::set_favorite(c.state, c.user, &[id_of(id, Kind::Item)?], on).await?;
    Ok(c.item(id).await?["UserData"].take())
}

/// Track ids of `values` (Jellyfin ids), each one this server gave.
fn item_ids(values: &[&str]) -> Result<Vec<i64>, ApiError> {
    values.iter().map(|v| id_of(v, Kind::Item)).collect()
}

async fn add(c: &Ctx<'_>, playlist: i64, items: Vec<i64>) -> Result<(), ApiError> {
    if items.is_empty() {
        return Ok(());
    }
    let _added = lists::add_items(
        State(c.state.clone()),
        c.user.clone(),
        ApiPath(playlist),
        ApiJson(AddItems { item_ids: items }),
    )
    .await?;
    Ok(())
}

/// `POST /Playlists` {Name, Ids} (or the same in the query): a new music playlist; its `Id`.
pub(super) async fn create_playlist(
    c: &Ctx<'_>,
    q: &Query,
    body: &Value,
) -> Result<Value, ApiError> {
    let name = field(body, "Name")
        .and_then(Value::as_str)
        .or(q.get("Name"))
        .ok_or_else(|| ApiError::BadRequest("Name is required".into()))?;
    let mut ids: Vec<&str> = field(body, "Ids")
        .and_then(Value::as_array)
        .map(|ids| ids.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();
    ids.extend(q.list("Ids"));
    let items = item_ids(&ids)?;
    let input = NewPlaylist {
        name: name.to_owned(),
        description: None,
        allowed_kinds: Some(vec!["music".into()]),
        rules: None,
    };
    let (_, axum::Json(summary)) =
        lists::create(State(c.state.clone()), c.user.clone(), ApiJson(input)).await?;
    add(c, summary.id, items).await?;
    Ok(serde_json::json!({ "Id": guid(Kind::Playlist, summary.id) }))
}

/// `POST /Playlists/{id}` {Name}: renamed.
pub(super) async fn rename_playlist(
    c: &Ctx<'_>,
    id: &str,
    q: &Query,
    body: &Value,
) -> Result<Value, ApiError> {
    let id = id_of(id, Kind::Playlist)?;
    let name = field(body, "Name")
        .and_then(Value::as_str)
        .or(q.get("Name"));
    if let Some(name) = name {
        let input = PlaylistUpdate {
            name: Some(name.to_owned()),
            description: None,
            allowed_kinds: None,
            any_kind: false,
            rules: None,
        };
        let _summary = lists::update(
            State(c.state.clone()),
            c.user.clone(),
            ApiPath(id),
            ApiJson(input),
        )
        .await?;
    }
    Ok(Value::Null)
}

/// `POST /Playlists/{id}/Items?Ids=`: tracks (albums, artists: their tracks) added at the end.
pub(super) async fn add_to_playlist(c: &Ctx<'_>, id: &str, q: &Query) -> Result<Value, ApiError> {
    add(c, id_of(id, Kind::Playlist)?, item_ids(&q.list("Ids"))?).await?;
    Ok(Value::Null)
}

/// `DELETE /Playlists/{id}/Items?EntryIds=`: those places taken out (their `PlaylistItemId`).
pub(super) async fn remove_from_playlist(
    c: &Ctx<'_>,
    id: &str,
    q: &Query,
) -> Result<Value, ApiError> {
    let playlist = id_of(id, Kind::Playlist)?;
    let entry_ids = q
        .list("EntryIds")
        .iter()
        .map(|e| id_of(e, Kind::Entry))
        .collect::<Result<Vec<_>, _>>()?;
    if !entry_ids.is_empty() {
        lists::remove_items(
            State(c.state.clone()),
            c.user.clone(),
            ApiPath(playlist),
            ApiJson(Entries { entry_ids }),
        )
        .await?;
    }
    Ok(Value::Null)
}

/// `DELETE /Items/{id}`: playlists only; music stays.
pub(super) async fn delete_playlist(c: &Ctx<'_>, id: &str) -> Result<Value, ApiError> {
    match parse_guid(id) {
        Some((Kind::Playlist, id)) => {
            lists::delete(State(c.state.clone()), c.user.clone(), ApiPath(id)).await?;
            Ok(Value::Null)
        }
        Some((Kind::Item, _)) => Err(ApiError::Forbidden),
        _ => Err(ApiError::NotFound),
    }
}

/// An instant mix of `id` (or the `Id` query): the radio's mix started from a track, album or
/// artist (their artists, similar ones and their genres), a playlist's tracks, a genre or a
/// library, drawn in batches up to `Limit` (at most [`MAX_MIX`]).
pub(super) async fn instant_mix(
    c: &Ctx<'_>,
    id: Option<&str>,
    q: &Query,
) -> Result<Value, ApiError> {
    let id = id.or(q.get("Id")).ok_or(ApiError::NotFound)?;
    let mut rules = MixRules::default();
    match parse_guid(id).ok_or(ApiError::NotFound)? {
        (Kind::Item, item) => {
            music_api::visible_music(c.state, c.user, &[item]).await?;
            rules.seeds = vec![item];
        }
        (Kind::Playlist, playlist) => {
            let (_, songs) = music_api::read_playlist(c.state, c.user, playlist).await?;
            rules.seeds = songs.iter().take(20).map(|s| s.id).collect();
        }
        (Kind::Genre, _) => {
            let genre = c.item(id).await?;
            rules.genres = vec![genre["Name"].as_str().unwrap_or_default().to_owned()];
        }
        (Kind::Library, library) => {
            c.item(id).await?;
            rules.libraries = vec![library];
        }
        _ => return Err(ApiError::NotFound),
    }
    rules.check()?;
    let limit = q
        .int("Limit")?
        .unwrap_or(MAX_MIX as i64)
        .clamp(1, MAX_MIX as i64) as usize;
    let mut picked: Vec<i64> = Vec::new();
    while picked.len() < limit {
        let batch = mix::next_tracks(c.state, c.user, &rules, &picked).await?;
        let fresh: Vec<i64> = batch
            .iter()
            .map(|p| p.item.id)
            .filter(|id| !picked.contains(id))
            .collect();
        if fresh.is_empty() {
            break;
        }
        picked.extend(fresh);
    }
    picked.truncate(limit);
    let songs = music_api::songs_by_ids(c.state, c.user, &picked).await?;
    let items: Vec<Value> = songs.iter().map(|s| c.song_json(s)).collect();
    let total = items.len() as i64;
    Ok(page(items, total, 0))
}
