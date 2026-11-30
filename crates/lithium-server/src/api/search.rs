//! Finding items across every library a user can see: by title (search) and by the ids metadata
//! providers give them (lookup). Apps connected to several servers use both to show one page per
//! title, whichever servers have it.

use axum::Json;
use axum::extract::State;
use serde::Deserialize;
use utoipa::IntoParams;

use super::items::{Item, item_select};
use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiQuery};
use crate::library::{age_filter, is_admin};

const DEFAULT_LIMIT: i64 = 40;
const MAX_LIMIT: i64 = 100;

/// Items in libraries the user bound as `?1` may see (`?2`: whether they are an admin).
const VISIBLE: &str = "(?2 OR EXISTS (SELECT 1 FROM library_access a WHERE a.library_id = i.library_id AND a.user_id = ?1))";

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct SearchQuery {
    /// Case-insensitive title search.
    pub q: String,
    /// At most this many results (default 40, at most 100).
    pub limit: Option<i64>,
}

/// Movies, shows, artists and other top-level items whose title contains `q`, in every library
/// the user can see. Titles starting with `q` come first.
#[utoipa::path(
    get,
    path = "/search",
    tag = "items",
    params(SearchQuery),
    responses((status = 200, body = Vec<Item>))
)]
pub async fn search(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<SearchQuery>,
) -> Result<Json<Vec<Item>>, ApiError> {
    let q = query.q.trim().to_lowercase();
    if q.is_empty() {
        return Ok(Json(Vec::new()));
    }
    let limit = query.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    let age = age_filter("i", current.user.max_age);
    let items = sqlx::query_as(&item_select(&format!(
        "WHERE i.parent_id IS NULL AND instr(lower(i.title), ?3) > 0 AND {VISIBLE} AND {age}
         ORDER BY instr(lower(i.title), ?3) > 1, i.sort_title, i.year, i.id LIMIT ?4"
    )))
    .bind(current.user.id)
    .bind(is_admin(&current))
    .bind(&q)
    .bind(limit)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(items))
}

/// Provider ids to look items up by; an item matches when any given id matches.
#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct LookupQuery {
    pub tmdb: Option<String>,
    pub imdb: Option<String>,
    pub thetvdb: Option<String>,
    pub tvmaze: Option<String>,
    pub musicbrainz: Option<String>,
    /// Only items of this kind (`movie`, `show`, …).
    pub kind: Option<String>,
}

/// Items the user can see that carry one of the given provider ids: the same title on this server.
#[utoipa::path(
    get,
    path = "/items/lookup",
    operation_id = "lookup_items",
    tag = "items",
    params(LookupQuery),
    responses((status = 200, body = Vec<Item>))
)]
pub async fn lookup(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<LookupQuery>,
) -> Result<Json<Vec<Item>>, ApiError> {
    let ids: Vec<(&str, &str)> = [
        ("tmdb", &query.tmdb),
        ("imdb", &query.imdb),
        ("thetvdb", &query.thetvdb),
        ("tvmaze", &query.tvmaze),
        ("musicbrainz", &query.musicbrainz),
    ]
    .into_iter()
    .filter_map(|(provider, id)| {
        let id = id.as_deref()?.trim();
        (!id.is_empty()).then_some((provider, id))
    })
    .collect();
    if ids.is_empty() {
        return Ok(Json(Vec::new()));
    }
    // Provider names are fixed above; only the ids are bound (from ?4 on).
    let any = ids
        .iter()
        .enumerate()
        .map(|(n, (provider, _))| {
            format!("json_extract(i.external_ids, '$.{provider}') = ?{}", n + 4)
        })
        .collect::<Vec<_>>()
        .join(" OR ");
    let age = age_filter("i", current.user.max_age);
    let sql = item_select(&format!(
        "WHERE ({any}) AND (?3 IS NULL OR i.kind = ?3) AND {VISIBLE} AND {age}
         ORDER BY i.library_id, i.id LIMIT {MAX_LIMIT}"
    ));
    let mut statement = sqlx::query_as(&sql)
        .bind(current.user.id)
        .bind(is_admin(&current))
        .bind(&query.kind);
    for (_, id) in &ids {
        statement = statement.bind(*id);
    }
    Ok(Json(statement.fetch_all(&state.db).await?))
}
