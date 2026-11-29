//! Per-user playback state: progress, watched, continue watching.

use axum::Json;
use axum::extract::State;
use serde::Deserialize;
use utoipa::ToSchema;

use crate::AppState;
use crate::api::items::{Item, item_select, visible_item};
use crate::auth::{CurrentUser, NOW};
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::library::{ItemKind, is_admin};

/// Share of the duration after which an item counts as watched.
const WATCHED_RATIO: f64 = 0.9;
const CONTINUE_LIMIT: i64 = 20;
const PLAYABLE: &str = "('movie', 'episode', 'track', 'video')";

fn playable(kind: ItemKind) -> bool {
    matches!(
        kind,
        ItemKind::Movie | ItemKind::Episode | ItemKind::Track | ItemKind::Video
    )
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct Progress {
    /// Playback position in seconds.
    pub position: f64,
    /// Item duration in seconds.
    pub duration: f64,
}

/// Saves the playback position. Past 90% of the duration the item becomes watched.
#[utoipa::path(
    put,
    path = "/items/{id}/progress",
    tag = "playback",
    params(("id" = i64, Path, description = "Item id (movie, episode, track or video)")),
    request_body = Progress,
    responses(
        (status = 200, body = Item),
        (status = 400, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn progress(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<Progress>,
) -> Result<Json<Item>, ApiError> {
    let item = visible_item(&state, &current, id).await?;
    if !playable(item.kind) {
        return Err(ApiError::BadRequest(
            "only movies, episodes, tracks and videos have progress".into(),
        ));
    }
    let valid = body.position.is_finite()
        && body.duration.is_finite()
        && body.position >= 0.0
        && body.duration > 0.0;
    if !valid {
        return Err(ApiError::BadRequest(
            "position must be ≥ 0 and duration > 0 (seconds)".into(),
        ));
    }
    let finished = body.position >= body.duration * WATCHED_RATIO;
    let sql = if finished {
        format!(
            "INSERT INTO user_item_state (user_id, item_id, position, duration, watched, play_count, last_played_at)
             VALUES (?1, ?2, 0, ?4, 1, 1, {NOW})
             ON CONFLICT (user_id, item_id) DO UPDATE SET
                position = 0, duration = ?4, watched = 1, play_count = play_count + 1, last_played_at = {NOW}"
        )
    } else {
        format!(
            "INSERT INTO user_item_state (user_id, item_id, position, duration, last_played_at)
             VALUES (?1, ?2, ?3, ?4, {NOW})
             ON CONFLICT (user_id, item_id) DO UPDATE SET position = ?3, duration = ?4, last_played_at = {NOW}"
        )
    };
    sqlx::query(&sql)
        .bind(current.user.id)
        .bind(id)
        .bind(body.position)
        .bind(body.duration)
        .execute(&state.db)
        .await?;
    Ok(Json(visible_item(&state, &current, id).await?))
}

async fn set_watched(
    state: &AppState,
    current: &CurrentUser,
    id: i64,
    watched: bool,
) -> Result<Item, ApiError> {
    visible_item(state, current, id).await?;
    sqlx::query(&format!(
        "INSERT INTO user_item_state (user_id, item_id, position, watched, play_count)
         SELECT ?1, d.id, 0, ?3, ?3 FROM items d
         WHERE d.kind IN {PLAYABLE}
           AND (d.id = ?2 OR d.parent_id = ?2 OR d.parent_id IN (SELECT id FROM items WHERE parent_id = ?2))
         ON CONFLICT (user_id, item_id) DO UPDATE SET
            position = 0,
            play_count = play_count + (excluded.watched AND NOT user_item_state.watched),
            watched = excluded.watched"
    ))
    .bind(current.user.id)
    .bind(id)
    .bind(watched)
    .execute(&state.db)
    .await?;
    visible_item(state, current, id).await
}

/// Marks an item, and every playable item below it, watched.
#[utoipa::path(
    put,
    path = "/items/{id}/watched",
    tag = "playback",
    params(("id" = i64, Path, description = "Item id")),
    responses((status = 200, body = Item), (status = 404, body = crate::error::Problem))
)]
pub async fn mark_watched(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Item>, ApiError> {
    Ok(Json(set_watched(&state, &current, id, true).await?))
}

/// Marks an item, and every playable item below it, unwatched.
#[utoipa::path(
    delete,
    path = "/items/{id}/watched",
    tag = "playback",
    params(("id" = i64, Path, description = "Item id")),
    responses((status = 200, body = Item), (status = 404, body = crate::error::Problem))
)]
pub async fn mark_unwatched(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Item>, ApiError> {
    Ok(Json(set_watched(&state, &current, id, false).await?))
}

/// Items the signed-in user started but did not finish, most recent first.
#[utoipa::path(get, path = "/me/continue", tag = "playback", responses((status = 200, body = Vec<Item>)))]
pub async fn continue_watching(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<Item>>, ApiError> {
    let age = crate::library::age_filter("i", current.user.max_age);
    let items = sqlx::query_as(&item_select(&format!(
        "WHERE {age} AND s.position > 0 AND s.watched = 0
           AND (?2 OR EXISTS (SELECT 1 FROM library_access a WHERE a.library_id = i.library_id AND a.user_id = ?1))
         ORDER BY s.last_played_at DESC, i.id LIMIT ?3"
    )))
    .bind(current.user.id)
    .bind(is_admin(&current))
    .bind(CONTINUE_LIMIT)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(items))
}
