//! Browsing library contents.

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiPath, ApiQuery};
use crate::library::{self, ItemKind};

const DEFAULT_LIMIT: i64 = 100;
const MAX_LIMIT: i64 = 500;

#[derive(Debug, Clone, Serialize, ToSchema, sqlx::FromRow)]
pub struct Item {
    pub id: i64,
    pub library_id: i64,
    pub parent_id: Option<i64>,
    pub kind: ItemKind,
    pub title: String,
    pub year: Option<i64>,
    /// Season, episode or track number.
    pub index_number: Option<i64>,
    pub added_at: String,
    /// Number of direct children (seasons, episodes, albums, tracks).
    pub child_count: i64,
}

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct MediaFile {
    pub id: i64,
    pub file_name: String,
    pub size: i64,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ItemDetail {
    #[serde(flatten)]
    pub item: Item,
    pub files: Vec<MediaFile>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ItemPage {
    pub items: Vec<Item>,
    /// Number of matching items across all pages.
    pub total: i64,
}

#[derive(Debug, Deserialize, IntoParams)]
pub struct ItemQuery {
    /// Case-insensitive title search.
    pub q: Option<String>,
    /// Page size (default 100, at most 500).
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

const ITEM_COLUMNS: &str =
    "i.id, i.library_id, i.parent_id, i.kind, i.title, i.year, i.index_number, i.added_at,
    (SELECT count(*) FROM items c WHERE c.parent_id = i.id) AS child_count";

/// An item the user may see; `404` otherwise.
async fn visible_item(state: &AppState, user: &CurrentUser, id: i64) -> Result<Item, ApiError> {
    let item: Item = sqlx::query_as(&format!(
        "SELECT {ITEM_COLUMNS} FROM items i WHERE i.id = ?"
    ))
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)?;
    library::visible_library(state, user, item.library_id).await?;
    Ok(item)
}

/// Top-level items of a library (movies, shows, artists or videos), sorted by title.
#[utoipa::path(
    get,
    path = "/libraries/{id}/items",
    tag = "items",
    params(("id" = i64, Path, description = "Library id"), ItemQuery),
    responses((status = 200, body = ItemPage), (status = 404, body = crate::error::Problem))
)]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiQuery(query): ApiQuery<ItemQuery>,
) -> Result<Json<ItemPage>, ApiError> {
    library::visible_library(&state, &current, id).await?;
    let limit = query.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    let offset = query.offset.unwrap_or(0).max(0);
    let q = query
        .q
        .map(|q| q.trim().to_lowercase())
        .filter(|q| !q.is_empty());
    let filter =
        "i.library_id = ? AND i.parent_id IS NULL AND (? IS NULL OR instr(lower(i.title), ?) > 0)";

    let total: i64 = sqlx::query_scalar(&format!("SELECT count(*) FROM items i WHERE {filter}"))
        .bind(id)
        .bind(&q)
        .bind(&q)
        .fetch_one(&state.db)
        .await?;
    let items = sqlx::query_as(&format!(
        "SELECT {ITEM_COLUMNS} FROM items i WHERE {filter} ORDER BY i.sort_title, i.year, i.id LIMIT ? OFFSET ?"
    ))
    .bind(id)
    .bind(&q)
    .bind(&q)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(ItemPage { items, total }))
}

/// One item with its files.
#[utoipa::path(
    get,
    path = "/items/{id}",
    tag = "items",
    params(("id" = i64, Path, description = "Item id")),
    responses((status = 200, body = ItemDetail), (status = 404, body = crate::error::Problem))
)]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<ItemDetail>, ApiError> {
    let item = visible_item(&state, &current, id).await?;
    let files: Vec<(i64, String, i64)> =
        sqlx::query_as("SELECT id, path, size FROM media_files WHERE item_id = ? ORDER BY path")
            .bind(id)
            .fetch_all(&state.db)
            .await?;
    let files = files
        .into_iter()
        .map(|(id, path, size)| MediaFile {
            id,
            file_name: std::path::Path::new(&path)
                .file_name()
                .map_or(path.clone(), |n| n.to_string_lossy().into_owned()),
            size,
        })
        .collect();
    Ok(Json(ItemDetail { item, files }))
}

/// Direct children of an item, by number then title.
#[utoipa::path(
    get,
    path = "/items/{id}/children",
    tag = "items",
    params(("id" = i64, Path, description = "Item id")),
    responses((status = 200, body = Vec<Item>), (status = 404, body = crate::error::Problem))
)]
pub async fn children(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Vec<Item>>, ApiError> {
    visible_item(&state, &current, id).await?;
    let children = sqlx::query_as(&format!(
        "SELECT {ITEM_COLUMNS} FROM items i WHERE i.parent_id = ?
         ORDER BY i.index_number IS NULL, i.index_number, i.sort_title, i.id"
    ))
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(children))
}
