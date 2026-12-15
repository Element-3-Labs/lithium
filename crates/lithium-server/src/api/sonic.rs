//! Sonic analysis for apps: what sounds like a song, an album or an artist, and a path of songs
//! from one to another (`crate::sonic`). Radios by sound are `RadioSource::sound`.

use std::collections::HashSet;

use axum::Json;
use axum::extract::{Query, State};
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use super::AppState;
use super::items::{Item, Playable, item_select, playable_ids, visible_item};
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::library::{ItemKind, item_visible};

/// The songs `current` may see, for the searches.
async fn visible_songs(state: &AppState, current: &CurrentUser) -> Result<HashSet<i64>, ApiError> {
    let ids: Vec<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT i.id FROM items i WHERE i.kind = 'track' AND {}",
        item_visible("i", current)
    )))
    .bind(current.user.id)
    .fetch_all(&state.db)
    .await?;
    Ok(ids.into_iter().collect())
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct SoundsLikeQuery {
    /// Songs to give (1–50, default 20); artists: up to 12.
    pub limit: Option<usize>,
}

/// What sounds like an item.
#[derive(Debug, Serialize, ToSchema)]
pub struct SoundsLike {
    /// The item's songs are analyzed (else both lists are empty).
    pub analyzed: bool,
    /// The closest songs, not the item's own.
    pub tracks: Vec<Playable>,
    /// The closest artists, not the item's own.
    pub artists: Vec<Item>,
}

#[utoipa::path(
    operation_id = "sounds_like",
    get,
    path = "/items/{id}/sounds-like",
    tag = "radio",
    params(("id" = i64, Path, description = "A track, album or artist"), SoundsLikeQuery),
    responses((status = 200, body = SoundsLike), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem))
)]
pub async fn sounds_like(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    Query(query): Query<SoundsLikeQuery>,
) -> Result<Json<SoundsLike>, ApiError> {
    let item = visible_item(&state, &current, id).await?;
    if !matches!(
        item.kind,
        ItemKind::Track | ItemKind::Album | ItemKind::Artist
    ) {
        return Err(ApiError::BadRequest(
            "sounds like is for a track, an album or an artist".into(),
        ));
    }
    let limit = query.limit.unwrap_or(20).clamp(1, 50);
    let index = crate::sonic::index(&state).await?;
    let own: HashSet<i64> = crate::sonic::songs_of(&state, id)
        .await?
        .into_iter()
        .collect();
    let Some(target) = index.centroid(&own.iter().copied().collect::<Vec<_>>()) else {
        return Ok(Json(SoundsLike {
            analyzed: false,
            tracks: Vec::new(),
            artists: Vec::new(),
        }));
    };
    // The item's own artist: an artist itself, an album's, a track's album's.
    let artist: Option<i64> = sqlx::query_scalar(
        "SELECT CASE i.kind WHEN 'artist' THEN i.id WHEN 'album' THEN i.parent_id
                ELSE (SELECT al.parent_id FROM items al WHERE al.id = i.parent_id) END FROM items i WHERE i.id = ?",
    )
    .bind(id)
    .fetch_one(&state.db)
    .await?;
    let visible = visible_songs(&state, &current).await?;
    let near = index.nearest(&target, limit, |song, _| {
        visible.contains(&song) && !own.contains(&song)
    });
    let tracks = playable_ids(
        &state,
        &current,
        &near.iter().map(|(id, _)| *id).collect::<Vec<_>>(),
    )
    .await?;
    let artist_ids: Vec<i64> = index
        .artists(&target, 12, artist)
        .iter()
        .map(|(a, _)| *a)
        .collect();
    let mut artists: Vec<Item> = sqlx::query_as(sqlx::AssertSqlSafe(item_select(&format!(
        "WHERE i.kind = 'artist' AND i.id IN (SELECT value FROM json_each(?2)) AND {}",
        item_visible("i", &current)
    ))))
    .bind(current.user.id)
    .bind(serde_json::to_string(&artist_ids).expect("ids serialize"))
    .fetch_all(&state.db)
    .await?;
    artists.sort_by_key(|a| artist_ids.iter().position(|id| *id == a.id));
    Ok(Json(SoundsLike {
        analyzed: true,
        tracks,
        artists,
    }))
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct SonicPath {
    /// The song it starts from, and the one it ends on.
    pub from: i64,
    pub to: i64,
    /// Songs in the path, both ends included (3–50, default 12).
    pub steps: Option<usize>,
}

/// A path of songs from one to another, each sounding a little more like the last.
#[utoipa::path(
    operation_id = "sonic_path",
    post,
    path = "/sonic/path",
    tag = "radio",
    request_body = SonicPath,
    responses((status = 200, body = Vec<Playable>), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem), (status = 409, body = crate::error::Problem))
)]
pub async fn path(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<SonicPath>,
) -> Result<Json<Vec<Playable>>, ApiError> {
    let steps = body.steps.unwrap_or(12);
    if !(3..=50).contains(&steps) {
        return Err(ApiError::BadRequest("steps is 3–50".into()));
    }
    for id in [body.from, body.to] {
        if visible_item(&state, &current, id).await?.kind != ItemKind::Track {
            return Err(ApiError::BadRequest(
                "a path goes from a song to a song".into(),
            ));
        }
    }
    if body.from == body.to {
        return Err(ApiError::BadRequest("a path goes to another song".into()));
    }
    let index = crate::sonic::index(&state).await?;
    let visible = visible_songs(&state, &current).await?;
    let path = index
        .path(body.from, body.to, steps, |song, _| visible.contains(&song))
        .ok_or_else(|| {
            ApiError::Conflict(
                "Lithium hasn’t listened to both songs yet: the Jobs page shows how far it is."
                    .into(),
            )
        })?;
    Ok(Json(playable_ids(&state, &current, &path).await?))
}
