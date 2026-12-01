//! Finding items across every library a user can see: by title (search) and by the ids metadata
//! providers give them (lookup). Apps connected to several servers use both to show one page per
//! title, whichever servers have it.

use axum::Json;
use axum::extract::State;
use serde::Deserialize;
use utoipa::{IntoParams, ToSchema};

use super::items::{Item, item_select};
use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson, ApiQuery};
use crate::library::item_visible;

const DEFAULT_LIMIT: i64 = 40;
const MAX_LIMIT: i64 = 100;

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct SearchQuery {
    /// Case-insensitive title search.
    pub q: String,
    /// At most this many results (default 40, at most 100).
    pub limit: Option<i64>,
    /// Results to skip, for the next page (default 0).
    pub offset: Option<i64>,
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
    let offset = query.offset.unwrap_or(0).max(0);
    let visible = item_visible("i", &current);
    let items = sqlx::query_as(&item_select(&format!(
        "WHERE i.parent_id IS NULL AND instr(lower(i.title), ?2) > 0 AND {visible}
         ORDER BY instr(lower(i.title), ?2) > 1, i.sort_title, i.year, i.id LIMIT ?3 OFFSET ?4"
    )))
    .bind(current.user.id)
    .bind(&q)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(items))
}

/// Provider ids to look items up by; an item matches when any given id matches.
#[derive(Debug, Deserialize, IntoParams, ToSchema)]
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
    let ids = provider_ids(&query);
    if ids.is_empty() {
        return Ok(Json(Vec::new()));
    }
    let any = any_id(&ids, 3);
    let visible = item_visible("i", &current);
    let sql = item_select(&format!(
        "WHERE ({any}) AND (?2 IS NULL OR i.kind = ?2) AND {visible}
         ORDER BY i.library_id, i.id LIMIT {MAX_LIMIT}"
    ));
    let mut statement = sqlx::query_as(&sql).bind(current.user.id).bind(&query.kind);
    for (_, id) in &ids {
        statement = statement.bind(*id);
    }
    Ok(Json(statement.fetch_all(&state.db).await?))
}

/// The non-empty provider ids of a lookup.
fn provider_ids(query: &LookupQuery) -> Vec<(&'static str, &str)> {
    [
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
    .collect()
}

/// SQL matching item `i` on any of `ids`. Provider names are fixed; the ids are bound from `?first` on.
fn any_id(ids: &[(&str, &str)], first: usize) -> String {
    ids.iter()
        .enumerate()
        .map(|(n, (provider, _))| {
            format!(
                "json_extract(i.external_ids, '$.{provider}') = ?{}",
                n + first
            )
        })
        .collect::<Vec<_>>()
        .join(" OR ")
}

/// The most titles `POST /items/present` checks at once.
const MAX_PRESENT: usize = 1000;

#[derive(Debug, Deserialize, ToSchema)]
pub struct PresentRequest {
    /// Up to 1000 titles, each with a kind and provider ids.
    pub titles: Vec<LookupQuery>,
}

/// Whether the user can see each title (same rules as lookup), in the order asked.
#[utoipa::path(
    post,
    path = "/items/present",
    operation_id = "present_items",
    tag = "items",
    request_body = PresentRequest,
    responses((status = 200, body = Vec<bool>), (status = 400, body = crate::error::Problem))
)]
pub async fn present(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<PresentRequest>,
) -> Result<Json<Vec<bool>>, ApiError> {
    if body.titles.len() > MAX_PRESENT {
        return Err(ApiError::BadRequest(format!(
            "at most {MAX_PRESENT} titles at once"
        )));
    }
    let visible = item_visible("i", &current);
    let mut out = Vec::with_capacity(body.titles.len());
    for title in &body.titles {
        let ids = provider_ids(title);
        if ids.is_empty() {
            out.push(false);
            continue;
        }
        let sql = format!(
            "SELECT EXISTS (SELECT 1 FROM items i WHERE ({}) AND (?1 IS NULL OR i.kind = ?1) AND {visible})",
            any_id(&ids, 2)
        );
        let mut statement = sqlx::query_scalar::<_, bool>(&sql).bind(&title.kind);
        for (_, id) in &ids {
            statement = statement.bind(*id);
        }
        out.push(statement.fetch_one(&state.db).await?);
    }
    Ok(Json(out))
}
