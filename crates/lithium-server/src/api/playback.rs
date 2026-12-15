//! Per-user playback state: progress, watched, continue watching.

use axum::Json;
use axum::extract::State;
use serde::Deserialize;
use utoipa::ToSchema;

use crate::AppState;
use crate::api::items::{Item, item_select, visible_item};
use crate::auth::{CurrentUser, NOW};
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::library::ItemKind;

/// Share of the duration after which an item counts as watched.
pub(crate) const WATCHED_RATIO: f64 = 0.9;
const CONTINUE_LIMIT: i64 = 20;
const PLAYABLE: &str = "('movie', 'episode', 'track', 'video')";

pub(crate) fn playable(kind: ItemKind) -> bool {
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
    /// Played without the server (a device offline): when, in RFC 3339. The report becomes its
    /// own play at that time, and moves the position only when nothing newer came since.
    pub played_at: Option<String>,
    /// With `played_at`: the seconds played (clamped to the duration).
    pub played_seconds: Option<f64>,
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
    match &body.played_at {
        Some(at) => {
            record_offline(&state, &current.user, id, &body, at).await?;
        }
        None => record_progress(&state, &current, id, body.position, body.duration).await?,
    }
    Ok(Json(visible_item(&state, &current, id).await?))
}

/// Saves `user`'s position in playable item `id` (and plays, watched state, playlists), for
/// `PUT /items/{id}/progress` and casting. The caller checked the item.
pub(crate) async fn record_progress(
    state: &AppState,
    current: &CurrentUser,
    id: i64,
    position: f64,
    duration: f64,
) -> Result<(), ApiError> {
    let valid = position.is_finite() && duration.is_finite() && position >= 0.0 && duration > 0.0;
    if !valid {
        return Err(ApiError::BadRequest(
            "position must be ≥ 0 and duration > 0 (seconds)".into(),
        ));
    }
    let user = &current.user;
    let finished = position >= duration * WATCHED_RATIO;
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
    sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(user.id)
        .bind(id)
        .bind(position)
        .bind(duration)
        .execute(&state.db)
        .await?;
    let play = record_play(state, current, id, position, duration).await?;
    crate::sync::stamp_state(state, user.id, id).await?;
    if finished {
        crate::api::playlists::finished(state, user, id).await?;
        crate::scrobble::played(state, user.id, id, play, None).await?;
        crate::tracking::watched(user.id);
    }
    Ok(())
}

/// Saves progress made without the server: a play of its own at `at` (never in the future),
/// and the position unless a newer one was saved since (another device, later).
pub(crate) async fn record_offline(
    state: &AppState,
    user: &crate::auth::User,
    id: i64,
    body: &Progress,
    at: &str,
) -> Result<(), ApiError> {
    let (position, duration) = (body.position, body.duration);
    let valid = position.is_finite() && duration.is_finite() && position >= 0.0 && duration > 0.0;
    let at: Option<String> = sqlx::query_scalar(
        "SELECT strftime('%Y-%m-%dT%H:%M:%SZ', min(julianday(?), julianday('now')))",
    )
    .bind(at)
    .fetch_one(&state.db)
    .await?;
    let (true, Some(at)) = (valid, at) else {
        return Err(ApiError::BadRequest(
            "position must be ≥ 0, duration > 0 (seconds), and played_at a date and time".into(),
        ));
    };
    let seconds = body.played_seconds.unwrap_or(0.0);
    let seconds = if seconds.is_finite() {
        seconds.clamp(0.0, duration)
    } else {
        0.0
    };
    let finished = position >= duration * WATCHED_RATIO;
    // Newer than what's saved: it sets the position; older: only the history and watched.
    let newer = "(user_item_state.last_played_at IS NULL OR user_item_state.last_played_at <= ?5)";
    let sql = if finished {
        format!(
            "INSERT INTO user_item_state (user_id, item_id, position, duration, watched, play_count, last_played_at)
             VALUES (?1, ?2, 0, ?4, 1, 1, ?5)
             ON CONFLICT (user_id, item_id) DO UPDATE SET
                position = CASE WHEN {newer} THEN 0 ELSE position END, duration = ?4, watched = 1,
                play_count = play_count + 1, last_played_at = max(coalesce(last_played_at, ''), ?5)"
        )
    } else {
        format!(
            "INSERT INTO user_item_state (user_id, item_id, position, duration, last_played_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT (user_id, item_id) DO UPDATE SET
                position = CASE WHEN {newer} THEN ?3 ELSE position END, duration = ?4,
                last_played_at = max(coalesce(last_played_at, ''), ?5)"
        )
    };
    sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(user.id)
        .bind(id)
        .bind(position)
        .bind(duration)
        .bind(&at)
        .execute(&state.db)
        .await?;
    let play = sqlx::query(
        "INSERT INTO plays (user_id, item_id, started_at, updated_at, last_position, duration, seconds)
         VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%SZ', julianday(?3) - ?6 / 86400.0), ?3, ?4, ?5, ?6)",
    )
    .bind(user.id)
    .bind(id)
    .bind(&at)
    .bind(position)
    .bind(duration)
    .bind(seconds)
    .execute(&state.db)
    .await?
    .last_insert_rowid();
    crate::sync::stamp_state(state, user.id, id).await?;
    if finished {
        crate::api::playlists::finished(state, user, id).await?;
        crate::scrobble::played(state, user.id, id, play, Some(&at)).await?;
        crate::tracking::watched(user.id);
    }
    Ok(())
}

/// A play continues while reports come less than this far apart.
const PLAY_GAP: &str = "-30 minutes";

/// Seconds watched between two reports: how far the position moved forward, at most the wall
/// time between the reports plus some slack; nothing when seeking back.
pub fn advance(last_position: f64, position: f64, elapsed: f64) -> f64 {
    (position - last_position).clamp(0.0, elapsed.max(0.0) + 5.0)
}

/// Adds a progress report to the person's current play of the item, or starts a new play
/// (telling their listening histories it's playing); the play's id.
async fn record_play(
    state: &AppState,
    current: &CurrentUser,
    item_id: i64,
    position: f64,
    duration: f64,
) -> Result<i64, ApiError> {
    let user_id = current.user.id;
    // How it plays now: a conversion running for this person and title, else the file as is.
    let mut method = "direct";
    for session in state
        .transcoder
        .active()
        .into_iter()
        .filter(|s| s.user_id == user_id)
    {
        let file_item: Option<i64> =
            sqlx::query_scalar("SELECT item_id FROM media_files WHERE id = ?")
                .bind(session.file_id)
                .fetch_optional(&state.db)
                .await?;
        if file_item == Some(item_id) {
            method = match session.method {
                crate::playback::decide::Method::Direct => "direct",
                crate::playback::decide::Method::Remux => "remux",
                crate::playback::decide::Method::Transcode => "transcode",
            };
        }
    }
    let open: Option<(i64, f64, f64)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT id, last_position, (julianday('now') - julianday(updated_at)) * 86400 FROM plays
         WHERE user_id = ? AND item_id = ? AND julianday(updated_at) > julianday('now', '{PLAY_GAP}')
         ORDER BY id DESC LIMIT 1"
    )))
    .bind(user_id)
    .bind(item_id)
    .fetch_optional(&state.db)
    .await?;
    match open {
        Some((id, last, elapsed)) => {
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "UPDATE plays SET seconds = seconds + ?, last_position = ?, duration = ?,
                 updated_at = {NOW},
                 method = CASE WHEN ?5 = 'transcode' OR coalesce(method, 'direct') = 'direct' THEN ?5 ELSE method END
                 WHERE id = ?4"
            )))
            .bind(advance(last, position, elapsed))
            .bind(position)
            .bind(duration)
            .bind(id)
            .bind(method)
            .execute(&state.db)
            .await?;
            Ok(id)
        }
        None => {
            let id = sqlx::query(sqlx::AssertSqlSafe(format!(
                "INSERT INTO plays (user_id, item_id, started_at, updated_at, last_position, duration, device, method)
                 VALUES (?, ?, {NOW}, {NOW}, ?, ?, (SELECT name FROM sessions WHERE id = ?), ?)"
            )))
            .bind(user_id)
            .bind(item_id)
            .bind(position)
            .bind(duration)
            .bind(current.session_id)
            .bind(method)
            .execute(&state.db)
            .await?
            .last_insert_rowid();
            if position < duration * WATCHED_RATIO {
                crate::scrobble::now_playing(state, user_id, item_id);
            }
            Ok(id)
        }
    }
}

async fn set_watched(
    state: &AppState,
    current: &CurrentUser,
    id: i64,
    watched: bool,
) -> Result<Item, ApiError> {
    visible_item(state, current, id).await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO user_item_state (user_id, item_id, position, watched, play_count)
         SELECT ?1, d.id, 0, ?3, ?3 FROM items d
         WHERE d.kind IN {PLAYABLE}
           AND (d.id = ?2 OR d.parent_id = ?2 OR d.parent_id IN (SELECT id FROM items WHERE parent_id = ?2))
         ON CONFLICT (user_id, item_id) DO UPDATE SET
            position = 0,
            play_count = play_count + (excluded.watched AND NOT user_item_state.watched),
            watched = excluded.watched"
    )))
    .bind(current.user.id)
    .bind(id)
    .bind(watched)
    .execute(&state.db)
    .await?;
    crate::sync::stamp_state(state, current.user.id, id).await?;
    if watched {
        crate::api::playlists::finished(state, &current.user, id).await?;
    }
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

/// Items the signed-in user started but did not finish, most recent first. Not songs: they start over.
#[utoipa::path(get, path = "/me/continue", tag = "playback", responses((status = 200, body = Vec<Item>)))]
pub async fn continue_watching(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<Item>>, ApiError> {
    let visible = crate::library::item_visible("i", &current);
    let items = sqlx::query_as(sqlx::AssertSqlSafe(item_select(&format!(
        "WHERE {visible} AND s.position > 0 AND s.watched = 0 AND i.kind != 'track'
         ORDER BY s.last_played_at DESC, i.id LIMIT ?2"
    ))))
    .bind(current.user.id)
    .bind(CONTINUE_LIMIT)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(items))
}

#[cfg(test)]
mod tests {
    use super::advance;

    #[test]
    fn watched_time_follows_the_position_within_the_time_that_passed() {
        // Ten seconds of playback between two reports ten seconds apart.
        assert_eq!(advance(100.0, 110.0, 10.0), 10.0);
        // Seeking back adds nothing.
        assert_eq!(advance(500.0, 100.0, 10.0), 0.0);
        // Seeking 30 minutes ahead counts only the time that passed (plus slack).
        assert_eq!(advance(100.0, 1900.0, 10.0), 15.0);
        // A clock oddity never subtracts.
        assert_eq!(advance(100.0, 101.0, -3.0), 1.0);
    }
}
