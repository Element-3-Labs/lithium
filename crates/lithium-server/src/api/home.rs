//! Home rows for any signed-in person: what others watch, what's new, what's next, and
//! something to rediscover. Each client merges the rows of every server it's signed in to.

use std::collections::HashMap;

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::api::items::{Item, NEWEST, item_select, item_select_with};
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiQuery};
use crate::library::item_visible;

/// Titles per row: by default, and at most.
const ROW: i64 = 20;
const MAX_ROW: i64 = 100;
/// How far a row can be paged: its titles are ranked or derived lists, recomputed per page.
const MAX_OFFSET: i64 = 900;
/// Avatars per title in Top watched.
const BADGES: i64 = 5;

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct HomeQuery {
    /// Comma-separated rows to compute: `available`, `top`, `listened`, `recent`, `next`,
    /// `rediscover`, `playlists` (default all).
    pub sections: Option<String>,
    /// Titles per row, 1–100 (default 20).
    pub limit: Option<i64>,
    /// Titles of each row to skip, for the next page: 0–900 (default 0).
    pub offset: Option<i64>,
    /// Comma-separated kinds Top watched keeps: `movie`, `show` (default both; `music` is
    /// ignored, music is in `listened`). Videos are always kept.
    pub top_kinds: Option<String>,
    /// The same, for Recently added.
    pub recent_kinds: Option<String>,
}

/// The music kinds in a `kept_kinds` list.
const MUSIC: &str = ", 'album', 'track', 'artist'";

/// The item kinds a `*_kinds` list keeps, quoted for SQL (fixed strings only).
fn kept_kinds(kinds: Option<&str>) -> Result<String, ApiError> {
    let mut kept = vec!["'video'"];
    for part in kinds
        .unwrap_or("movie,show,music")
        .split(',')
        .map(str::trim)
    {
        match part {
            "movie" => kept.push("'movie'"),
            "show" => kept.push("'show'"),
            "music" => kept.push(&MUSIC[2..]),
            "" => {}
            other => return Err(ApiError::BadRequest(format!("unknown kind: {other}"))),
        }
    }
    Ok(kept.join(", "))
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

/// An episode with its season number.
#[derive(sqlx::FromRow)]
struct EpisodeRow {
    #[sqlx(flatten)]
    item: Item,
    season: i64,
}

/// A title the caller asked for that is now here.
#[derive(Debug, Serialize, ToSchema)]
pub struct AvailableTitle {
    pub request_id: i64,
    pub item: Item,
}

#[derive(Debug, Default, Serialize, ToSchema)]
pub struct Home {
    /// The caller's requests that became available (until dismissed).
    pub available: Vec<AvailableTitle>,
    pub top: Vec<WatchedTitle>,
    /// Top listened: the albums most played in the last 30 days (a track counts for its album).
    pub listened: Vec<WatchedTitle>,
    pub recent: Vec<RecentTitle>,
    pub next: Vec<NextEpisode>,
    pub rediscover: Vec<Item>,
    /// The caller's playlists they show on Home, each with its first titles.
    pub playlists: Vec<crate::api::playlists::HomePlaylist>,
}

/// The caller's view of the items `ids`, in that order.
async fn items(
    state: &AppState,
    current: &CurrentUser,
    ids: &[i64],
) -> Result<Vec<Item>, ApiError> {
    let mut items = Vec::with_capacity(ids.len());
    for id in ids {
        let item: Option<Item> =
            sqlx::query_as(sqlx::AssertSqlSafe(item_select("WHERE i.id = ?2")))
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
    let limit = query.limit.unwrap_or(ROW).clamp(1, MAX_ROW);
    let offset = query.offset.unwrap_or(0).max(0);
    if offset > MAX_OFFSET {
        return Err(ApiError::BadRequest(format!(
            "offset is at most {MAX_OFFSET}"
        )));
    }
    let (top_kinds, recent_kinds) = (
        // Music has its own row (`listened`).
        kept_kinds(query.top_kinds.as_deref())?.replace(MUSIC, ""),
        kept_kinds(query.recent_kinds.as_deref())?,
    );
    let mut home = Home::default();
    if wanted("available") {
        let found = crate::api::requests::available(&state, &current, limit + offset).await?;
        for (request_id, item) in found.into_iter().skip(offset as usize) {
            if let Some(item) = items(&state, &current, &[item]).await?.pop() {
                home.available.push(AvailableTitle { request_id, item });
            }
        }
    }
    if wanted("top") {
        home.top = top(&state, &current, &top_kinds, limit, offset).await?;
    }
    if wanted("listened") {
        home.listened = top(&state, &current, "'album'", limit, offset).await?;
    }
    if wanted("recent") {
        home.recent = recent(&state, &current, &recent_kinds, limit, offset).await?;
    }
    if wanted("next") {
        home.next = next(&state, &current, limit, offset).await?;
    }
    if wanted("rediscover") {
        home.rediscover = rediscover(&state, &current, limit, offset).await?;
    }
    if wanted("playlists") {
        home.playlists = crate::api::playlists::home_rows(&state, &current, limit, offset).await?;
    }
    Ok(Json(home))
}

/// Most played in the last 30 days by everyone on this server; episodes count for their show,
/// tracks for their album.
async fn top(
    state: &AppState,
    current: &CurrentUser,
    kinds: &str,
    limit: i64,
    offset: i64,
) -> Result<Vec<WatchedTitle>, ApiError> {
    let ranked: Vec<(i64, i64, i64)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "WITH p AS (
           SELECT p.user_id, CASE WHEN e.kind = 'episode'
             THEN coalesce((SELECT c.parent_id FROM items c WHERE c.id = e.parent_id), e.id)
             WHEN e.kind = 'track' THEN coalesce(e.parent_id, e.id)
             ELSE e.id END AS title_id
           FROM plays p JOIN items e ON e.id = p.item_id
           WHERE julianday(p.started_at) >= julianday('now', '-30 days'))
         SELECT t.id, count(*) AS plays, count(DISTINCT p.user_id) AS viewers
         FROM p JOIN items t ON t.id = p.title_id
         WHERE t.kind IN ({kinds}) AND {} AND {}
         GROUP BY t.id ORDER BY viewers DESC, plays DESC, t.id LIMIT ?1 OFFSET ?2",
        item_visible("t", current),
        crate::library::own_media("t")
    )))
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.db)
    .await?;

    let mut top = Vec::with_capacity(ranked.len());
    for (id, plays, viewers) in ranked {
        let Some(item) = items(state, current, &[id]).await?.pop() else {
            continue;
        };
        let badges: Vec<Badge> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT u.display_name AS name, {} AS avatar_url
             FROM plays p JOIN items e ON e.id = p.item_id JOIN users u ON u.id = p.user_id
             WHERE (e.id = ?1 OR e.parent_id = ?1 OR e.parent_id IN (SELECT c.id FROM items c WHERE c.parent_id = ?1))
               AND julianday(p.started_at) >= julianday('now', '-30 days') AND u.share_activity = 1
             GROUP BY u.id ORDER BY max(p.started_at) DESC LIMIT ?2",
            AVATAR_URL
        )))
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
const AVATAR_URL: &str =
    "COALESCE((SELECT '/api/v1/users/' || a.user_id || '/avatar?v=' || a.version
     FROM user_avatars a WHERE a.user_id = u.id),
     CASE WHEN u.email IS NOT NULL THEN '/api/v1/users/' || u.id || '/avatar?v=gravatar' END)";

/// Newest movies, shows and videos; a show counts from its newest episode.
async fn recent(
    state: &AppState,
    current: &CurrentUser,
    kinds: &str,
    limit: i64,
    offset: i64,
) -> Result<Vec<RecentTitle>, ApiError> {
    let rows: Vec<(i64, String, i64)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT i.id, {NEWEST} AS newest,
           (SELECT count(*) FROM items c JOIN items e ON e.parent_id = c.id
            WHERE c.parent_id = i.id AND julianday(e.added_at) >= julianday('now', '-14 days')
              AND julianday(e.added_at) > julianday(i.added_at) + 1.0 / 24) AS new_episodes
         FROM items i
         WHERE (i.parent_id IS NULL OR i.kind = 'album') AND i.kind IN ({kinds}) AND i.kind NOT IN ('track', 'artist') AND {} AND {}
         ORDER BY newest DESC, i.id DESC LIMIT ?1 OFFSET ?2",
        item_visible("i", current),
        crate::library::own_media("i")
    )))
    .bind(limit)
    .bind(offset)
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

/// Where the caller is in each show: the furthest episode they watched (so rewatching an
/// early one doesn't move them back), most recently watched show first. Rows are
/// (show, season, episode, watched at).
pub fn latest_per_show(rows: Vec<(i64, i64, i64, String)>) -> Vec<(i64, i64, i64)> {
    // Per show: (furthest season and episode, most recent watch).
    let mut shows: HashMap<i64, ((i64, i64), String)> = HashMap::new();
    for (show, season, episode, at) in rows {
        let entry = shows.entry(show).or_insert(((season, episode), at.clone()));
        entry.0 = entry.0.max((season, episode));
        if at > entry.1 {
            entry.1 = at;
        }
    }
    let mut shows: Vec<_> = shows.into_iter().collect();
    shows.sort_by(|a, b| b.1.1.cmp(&a.1.1).then(a.0.cmp(&b.0)));
    shows
        .into_iter()
        .map(|(show, ((season, episode), _))| (show, season, episode))
        .collect()
}

/// For shows watched in the last 90 days, the episode after the latest one watched, when it
/// exists and hasn't been started (one in progress is already in Continue watching).
pub(crate) async fn next(
    state: &AppState,
    current: &CurrentUser,
    limit: i64,
    offset: i64,
) -> Result<Vec<NextEpisode>, ApiError> {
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
    // Shows with a next episode before this page's first.
    let mut skip = offset;
    for (show, season, episode) in latest_per_show(watched) {
        if next.len() as i64 >= limit {
            break;
        }
        // The season number comes along with the episode (`se`), in the same query.
        let found: Option<EpisodeRow> = sqlx::query_as(sqlx::AssertSqlSafe(item_select_with(
            ", se.index_number AS season",
            &format!(
                "JOIN items se ON se.id = i.parent_id
                 WHERE i.kind = 'episode' AND se.parent_id = ?2 AND se.index_number >= 1
                   AND (se.index_number > ?3 OR (se.index_number = ?3 AND i.index_number > ?4))
                   AND {}
                 ORDER BY se.index_number, i.index_number LIMIT 1",
                item_visible("i", current)
            ),
        )))
        .bind(current.user.id)
        .bind(show)
        .bind(season)
        .bind(episode)
        .fetch_optional(&state.db)
        .await?;
        let Some(EpisodeRow {
            item: episode,
            season,
        }) = found
        else {
            continue;
        };
        if episode.watched || episode.position > 0.0 {
            continue;
        }
        if skip > 0 {
            skip -= 1;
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

/// Position of title `id` in the order of day `day`: a 64-bit mix (splitmix64) of both, so
/// every day gives a genuinely different order and the same day always the same one.
pub fn daily_rank(id: i64, day: i64) -> u64 {
    let mut x = (id as u64) ^ (day as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15);
    x = (x ^ (x >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    x ^ (x >> 31)
}

/// Days since 1970 (UTC): Rediscover changes once a day.
fn today() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| (d.as_secs() / 86_400) as i64)
}

/// Well-rated movies and shows the caller never started, in an order that changes daily.
async fn rediscover(
    state: &AppState,
    current: &CurrentUser,
    limit: i64,
    offset: i64,
) -> Result<Vec<Item>, ApiError> {
    // What the caller started, gathered once (movies, and shows through their episodes): checked
    // per title, it was a scan of their whole history for each one (seconds with a big history).
    let mut ids: Vec<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "WITH started AS (
           SELECT s.item_id AS id FROM user_item_state s
            WHERE s.user_id = ?1 AND (s.position > 0 OR s.watched = 1)
           UNION
           SELECT se.parent_id FROM user_item_state s
             JOIN items e ON e.id = s.item_id AND e.kind = 'episode' JOIN items se ON se.id = e.parent_id
            WHERE s.user_id = ?1 AND (s.position > 0 OR s.watched = 1))
         SELECT i.id FROM items i
         WHERE i.parent_id IS NULL AND i.kind IN ('movie', 'show') AND {} AND {}
           AND i.id NOT IN started
           AND EXISTS (SELECT 1 FROM json_each(i.scores) sc
             WHERE json_extract(sc.value, '$.max') > 0
               AND json_extract(sc.value, '$.value') * 1.0 / json_extract(sc.value, '$.max') >= 0.7)
",
        item_visible("i", current),
        crate::library::own_media("i")
    )))
    .bind(current.user.id)
    .fetch_all(&state.db)
    .await?;
    let day = today();
    ids.sort_by_key(|&id| daily_rank(id, day));
    let page: Vec<i64> = ids
        .into_iter()
        .skip(offset as usize)
        .take(limit as usize)
        .collect();
    items(state, current, &page).await
}

#[cfg(test)]
mod tests {
    use super::{daily_rank, latest_per_show};

    #[test]
    fn where_each_show_is_most_recently_watched_show_first() {
        let rows = vec![
            (1, 1, 1, "2026-11-01T10:00:00Z".to_owned()),
            (1, 1, 2, "2026-11-02T10:00:00Z".to_owned()),
            (2, 3, 4, "2026-11-03T10:00:00Z".to_owned()),
            // Marked watched together: the later episode is where they are.
            (3, 1, 5, "2026-10-01T10:00:00Z".to_owned()),
            (3, 2, 1, "2026-10-01T10:00:00Z".to_owned()),
            // Watched up to S01E05, then rewatched E01 today: still at E05, and first.
            (4, 1, 5, "2026-10-15T10:00:00Z".to_owned()),
            (4, 1, 1, "2026-11-04T10:00:00Z".to_owned()),
        ];
        assert_eq!(
            latest_per_show(rows),
            vec![(4, 1, 5), (2, 3, 4), (1, 1, 2), (3, 2, 1)]
        );
    }

    #[test]
    fn the_daily_order_holds_for_a_day_and_changes_the_next() {
        let order = |day| {
            let mut ids: Vec<i64> = (1..=50).collect();
            ids.sort_by_key(|&id| daily_rank(id, day));
            ids
        };
        assert_eq!(order(20_000), order(20_000));
        let (today, tomorrow) = (order(20_000), order(20_001));
        let moved = today.iter().zip(&tomorrow).filter(|(a, b)| a != b).count();
        assert!(moved > 40, "only {moved} of 50 titles moved");
        // A shuffle, not the id order.
        assert_ne!(today, (1..=50).collect::<Vec<_>>());
    }
}
