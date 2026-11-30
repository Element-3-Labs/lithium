//! Home rows for any signed-in person: what others watch, what's new, what's next, and
//! something to rediscover. Each client merges the rows of every server it's signed in to.

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::api::items::{Item, NEWEST, item_select};
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiQuery};
use crate::library::{age_filter, is_admin};

/// Titles per row.
const ROW: i64 = 20;
/// Avatars per title in Top watched.
const BADGES: i64 = 5;

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct HomeQuery {
    /// Comma-separated rows to compute: `top`, `recent`, `next`, `rediscover` (default all).
    pub sections: Option<String>,
}

/// Someone who watched a title and shares it.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct Badge {
    pub name: String,
    pub avatar_url: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct WatchedTitle {
    pub item: Item,
    /// Plays in the last 30 days.
    pub plays: i64,
    /// People who played it, including those who don't share it.
    pub viewers: i64,
    /// Up to 5 people who share what they watch, most recent first.
    pub badges: Vec<Badge>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct RecentTitle {
    pub item: Item,
    /// When it last got something new (a show: its newest episode).
    pub added_at: String,
    /// For a show already in the library: episodes added in the last 14 days.
    pub new_episodes: i64,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct NextEpisode {
    pub show: Item,
    pub episode: Item,
    /// Season number of `episode`.
    pub season: i64,
}

#[derive(Debug, Default, Serialize, ToSchema)]
pub struct Home {
    pub top: Vec<WatchedTitle>,
    pub recent: Vec<RecentTitle>,
    pub next: Vec<NextEpisode>,
    pub rediscover: Vec<Item>,
}

/// Title `t` is in a library the caller sees and within their age limit (`?1` user, `?2` admin).
fn visible(t: &str, current: &CurrentUser) -> String {
    format!(
        "(?2 OR EXISTS (SELECT 1 FROM library_access a WHERE a.library_id = {t}.library_id AND a.user_id = ?1)) AND {}",
        age_filter(t, current.user.max_age)
    )
}

/// The caller's view of the items `ids`, in that order.
async fn items(
    state: &AppState,
    current: &CurrentUser,
    ids: &[i64],
) -> Result<Vec<Item>, ApiError> {
    let mut items = Vec::with_capacity(ids.len());
    for id in ids {
        let item: Option<Item> = sqlx::query_as(&item_select("WHERE i.id = ?2"))
            .bind(current.user.id)
            .bind(id)
            .fetch_optional(&state.db)
            .await?;
        items.extend(item);
    }
    Ok(items)
}

/// Home rows for the caller, only the ones asked for.
#[utoipa::path(get, path = "/home", operation_id = "home", tag = "items", params(HomeQuery),
    responses((status = 200, body = Home)))]
pub async fn home(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<HomeQuery>,
) -> Result<Json<Home>, ApiError> {
    let wanted = |name: &str| {
        query
            .sections
            .as_deref()
            .is_none_or(|s| s.split(',').any(|part| part.trim() == name))
    };
    let mut home = Home::default();
    if wanted("top") {
        home.top = top(&state, &current).await?;
    }
    if wanted("recent") {
        home.recent = recent(&state, &current).await?;
    }
    if wanted("next") {
        home.next = next(&state, &current).await?;
    }
    if wanted("rediscover") {
        home.rediscover = rediscover(&state, &current).await?;
    }
    Ok(Json(home))
}

/// Most watched in the last 30 days by everyone on this server; episodes count for their show.
async fn top(state: &AppState, current: &CurrentUser) -> Result<Vec<WatchedTitle>, ApiError> {
    let ranked: Vec<(i64, i64, i64)> = sqlx::query_as(&format!(
        "WITH p AS (
           SELECT p.user_id, CASE WHEN e.kind = 'episode'
             THEN coalesce((SELECT c.parent_id FROM items c WHERE c.id = e.parent_id), e.id)
             ELSE e.id END AS title_id
           FROM plays p JOIN items e ON e.id = p.item_id
           WHERE julianday(p.started_at) >= julianday('now', '-30 days'))
         SELECT t.id, count(*) AS plays, count(DISTINCT p.user_id) AS viewers
         FROM p JOIN items t ON t.id = p.title_id
         WHERE {}
         GROUP BY t.id ORDER BY viewers DESC, plays DESC, t.id LIMIT ?3",
        visible("t", current)
    ))
    .bind(current.user.id)
    .bind(is_admin(current))
    .bind(ROW)
    .fetch_all(&state.db)
    .await?;

    let mut top = Vec::with_capacity(ranked.len());
    for (id, plays, viewers) in ranked {
        let Some(item) = items(state, current, &[id]).await?.pop() else {
            continue;
        };
        let badges: Vec<Badge> = sqlx::query_as(&format!(
            "SELECT u.display_name AS name, {} AS avatar_url
             FROM plays p JOIN items e ON e.id = p.item_id JOIN users u ON u.id = p.user_id
             WHERE (e.id = ?1 OR e.parent_id IN (SELECT c.id FROM items c WHERE c.parent_id = ?1))
               AND julianday(p.started_at) >= julianday('now', '-30 days') AND u.share_activity = 1
             GROUP BY u.id ORDER BY max(p.started_at) DESC LIMIT ?2",
            AVATAR_URL
        ))
        .bind(id)
        .bind(BADGES)
        .fetch_all(&state.db)
        .await?;
        top.push(WatchedTitle {
            item,
            plays,
            viewers,
            badges,
        });
    }
    Ok(top)
}

/// Avatar URL of `users` row `u`, as the user APIs build it.
const AVATAR_URL: &str = "(SELECT '/api/v1/users/' || a.user_id || '/avatar?v=' || a.version
     FROM user_avatars a WHERE a.user_id = u.id)";

/// Newest movies, shows and videos; a show counts from its newest episode.
async fn recent(state: &AppState, current: &CurrentUser) -> Result<Vec<RecentTitle>, ApiError> {
    let rows: Vec<(i64, String, i64)> = sqlx::query_as(&format!(
        "SELECT i.id, {NEWEST} AS newest,
           (SELECT count(*) FROM items c JOIN items e ON e.parent_id = c.id
            WHERE c.parent_id = i.id AND julianday(e.added_at) >= julianday('now', '-14 days')
              AND julianday(e.added_at) > julianday(i.added_at) + 1.0 / 24) AS new_episodes
         FROM items i
         WHERE i.parent_id IS NULL AND i.kind IN ('movie', 'show', 'video') AND {}
         ORDER BY newest DESC, i.id DESC LIMIT ?3",
        visible("i", current)
    ))
    .bind(current.user.id)
    .bind(is_admin(current))
    .bind(ROW)
    .fetch_all(&state.db)
    .await?;
    let mut recent = Vec::with_capacity(rows.len());
    for (id, added_at, new_episodes) in rows {
        if let Some(item) = items(state, current, &[id]).await?.pop() {
            recent.push(RecentTitle {
                item,
                added_at,
                new_episodes,
            });
        }
    }
    Ok(recent)
}

/// Where the caller is in each show: the latest watched episode of every show, most recently
/// watched show first. Rows are (show, season, episode, watched at).
pub fn latest_per_show(mut rows: Vec<(i64, i64, i64, String)>) -> Vec<(i64, i64, i64)> {
    // Newest first; for the same moment (marked watched together) the later episode wins.
    rows.sort_by(|a, b| b.3.cmp(&a.3).then((b.1, b.2).cmp(&(a.1, a.2))));
    let mut seen = std::collections::HashSet::new();
    rows.into_iter()
        .filter(|row| seen.insert(row.0))
        .map(|(show, season, episode, _)| (show, season, episode))
        .collect()
}

/// For shows watched in the last 90 days, the episode after the latest one watched, when it
/// exists and hasn't been started (one in progress is already in Continue watching).
async fn next(state: &AppState, current: &CurrentUser) -> Result<Vec<NextEpisode>, ApiError> {
    let watched: Vec<(i64, i64, i64, String)> = sqlx::query_as(
        "SELECT sh.id, se.index_number, e.index_number, s.last_played_at
         FROM user_item_state s
         JOIN items e ON e.id = s.item_id AND e.kind = 'episode'
         JOIN items se ON se.id = e.parent_id JOIN items sh ON sh.id = se.parent_id
         WHERE s.user_id = ? AND s.watched = 1 AND s.last_played_at IS NOT NULL
           AND se.index_number IS NOT NULL AND e.index_number IS NOT NULL
           AND julianday(s.last_played_at) >= julianday('now', '-90 days')",
    )
    .bind(current.user.id)
    .fetch_all(&state.db)
    .await?;

    let mut next = Vec::new();
    for (show, season, episode) in latest_per_show(watched) {
        if next.len() as i64 >= ROW {
            break;
        }
        let found: Option<(Item, i64)> = {
            let row: Option<Item> = sqlx::query_as(&item_select(&format!(
                "JOIN items se ON se.id = i.parent_id
                 WHERE i.kind = 'episode' AND se.parent_id = ?3 AND se.index_number >= 1
                   AND (se.index_number > ?4 OR (se.index_number = ?4 AND i.index_number > ?5))
                   AND {}
                 ORDER BY se.index_number, i.index_number LIMIT 1",
                visible("i", current)
            )))
            .bind(current.user.id)
            .bind(is_admin(current))
            .bind(show)
            .bind(season)
            .bind(episode)
            .fetch_optional(&state.db)
            .await?;
            match row {
                Some(episode) => {
                    let season: i64 =
                        sqlx::query_scalar("SELECT index_number FROM items WHERE id = ?")
                            .bind(episode.parent_id)
                            .fetch_one(&state.db)
                            .await?;
                    Some((episode, season))
                }
                None => None,
            }
        };
        let Some((episode, season)) = found else {
            continue;
        };
        if episode.watched || episode.position > 0.0 {
            continue;
        }
        if let Some(show) = items(state, current, &[show]).await?.pop() {
            next.push(NextEpisode {
                show,
                episode,
                season,
            });
        }
    }
    Ok(next)
}

/// Well-rated movies and shows the caller never started, in an order that changes daily.
async fn rediscover(state: &AppState, current: &CurrentUser) -> Result<Vec<Item>, ApiError> {
    let ids: Vec<i64> = sqlx::query_scalar(&format!(
        "SELECT i.id FROM items i
         WHERE i.parent_id IS NULL AND i.kind IN ('movie', 'show') AND {}
           AND NOT EXISTS (SELECT 1 FROM user_item_state s
             WHERE s.user_id = ?1 AND (s.position > 0 OR s.watched = 1)
               AND (s.item_id = i.id OR s.item_id IN
                 (SELECT e.id FROM items c JOIN items e ON e.parent_id = c.id WHERE c.parent_id = i.id)))
           AND EXISTS (SELECT 1 FROM json_each(i.scores) sc
             WHERE json_extract(sc.value, '$.max') > 0
               AND json_extract(sc.value, '$.value') * 1.0 / json_extract(sc.value, '$.max') >= 0.7)
         ORDER BY (i.id * 1103515245 + CAST(julianday('now') AS INTEGER)) % 2147483647, i.id
         LIMIT ?3",
        visible("i", current)
    ))
    .bind(current.user.id)
    .bind(is_admin(current))
    .bind(ROW)
    .fetch_all(&state.db)
    .await?;
    items(state, current, &ids).await
}

#[cfg(test)]
mod tests {
    use super::latest_per_show;

    #[test]
    fn the_latest_watched_episode_of_each_show_most_recent_show_first() {
        let rows = vec![
            (1, 1, 1, "2026-11-01T10:00:00Z".to_owned()),
            (1, 1, 2, "2026-11-02T10:00:00Z".to_owned()),
            (2, 3, 4, "2026-11-03T10:00:00Z".to_owned()),
            // Marked watched together: the later episode is where they are.
            (3, 1, 5, "2026-10-01T10:00:00Z".to_owned()),
            (3, 2, 1, "2026-10-01T10:00:00Z".to_owned()),
        ];
        assert_eq!(latest_per_show(rows), vec![(2, 3, 4), (1, 1, 2), (3, 2, 1)]);
    }
}
