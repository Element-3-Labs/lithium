//! Collections of a library's titles: TMDB box sets made as films are matched (`auto`), ones admins
//! fill by hand (`manual`), and ones filled by the smart playlists' rules (`smart`).

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::api::items::{Item, item_select, visible_item};
use crate::api::playlists::{SmartRules, check_rules, smart_rows};
use crate::auth::{Admin, CurrentUser, NOW};
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::library::{LibraryKind, item_visible, visible_library};

/// A box set shows once the library has this many of its films: one film isn't a set.
const BOX_SET_MIN: usize = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(rename_all = "lowercase")]
pub enum CollectionKind {
    /// A box set from TMDB, filled as films are matched.
    Auto,
    /// Filled by hand by admins.
    Manual,
    /// Filled by rules.
    Smart,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Collection {
    pub id: i64,
    pub library_id: i64,
    pub name: String,
    pub summary: Option<String>,
    pub kind: CollectionKind,
    /// What fills a smart collection.
    pub rules: Option<SmartRules>,
    /// Titles the caller may see.
    pub item_count: i64,
    /// Posters of its first titles, up to four.
    pub covers: Vec<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct CollectionDetail {
    #[serde(flatten)]
    pub collection: Collection,
    /// Its titles: a box set's by year, a manual one's in its order.
    pub items: Vec<Item>,
}

#[derive(sqlx::FromRow)]
struct Row {
    id: i64,
    library_id: i64,
    name: String,
    summary: Option<String>,
    kind: CollectionKind,
    rules: Option<String>,
}

const COLUMNS: &str = "id, library_id, name, summary, kind, rules";

/// The titles of `row` that `current` may see, in its order.
async fn items_of(
    state: &AppState,
    current: &CurrentUser,
    row: &Row,
) -> Result<Vec<Item>, ApiError> {
    if row.kind == CollectionKind::Smart {
        let Some(rules) = row
            .rules
            .as_deref()
            .and_then(|r| serde_json::from_str::<SmartRules>(r).ok())
        else {
            return Ok(Vec::new());
        };
        return smart_rows(state, current, &rules, "").await;
    }
    let order = if row.kind == CollectionKind::Auto {
        "i.year IS NULL, i.year, i.sort_title"
    } else {
        "ci.position, i.sort_title"
    };
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(item_select(&format!(
        "JOIN collection_items ci ON ci.item_id = i.id AND ci.collection_id = ?2
         WHERE {} ORDER BY {order}",
        item_visible("i", current)
    ))))
    .bind(current.user.id)
    .bind(row.id)
    .fetch_all(&state.db)
    .await?)
}

fn collection(row: Row, items: &[Item]) -> Collection {
    Collection {
        id: row.id,
        library_id: row.library_id,
        name: row.name,
        summary: row.summary,
        kind: row.kind,
        rules: row
            .rules
            .as_deref()
            .and_then(|r| serde_json::from_str(r).ok()),
        item_count: items.len() as i64,
        covers: items
            .iter()
            .filter_map(|i| i.poster_url.clone())
            .take(4)
            .collect(),
    }
}

/// A collection `current` may see: in a library they see; `404` otherwise.
async fn visible(state: &AppState, current: &CurrentUser, id: i64) -> Result<Row, ApiError> {
    let row: Row = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM collections WHERE id = ?"
    )))
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)?;
    visible_library(state, current, row.library_id).await?;
    Ok(row)
}

/// A library's collections, by name: box sets once it has two of their films (anyone who sees the library).
#[utoipa::path(operation_id = "list_collections", get, path = "/libraries/{id}/collections", tag = "items",
    params(("id" = i64, Path, description = "Library id")),
    responses((status = 200, body = Vec<Collection>), (status = 404, body = crate::error::Problem)))]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Vec<Collection>>, ApiError> {
    visible_library(&state, &current, id).await?;
    let rows: Vec<Row> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM collections WHERE library_id = ? ORDER BY name COLLATE NOCASE"
    )))
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    let mut list = Vec::new();
    for row in rows {
        let items = items_of(&state, &current, &row).await?;
        let shown = match row.kind {
            CollectionKind::Auto => items.len() >= BOX_SET_MIN,
            // Admins see their empty collections, to fill them.
            _ => !items.is_empty() || crate::library::is_admin(&current),
        };
        if shown {
            list.push(collection(row, &items));
        }
    }
    Ok(Json(list))
}

/// A collection and its titles.
#[utoipa::path(operation_id = "get_collection", get, path = "/collections/{id}", tag = "items",
    params(("id" = i64, Path, description = "Collection id")),
    responses((status = 200, body = CollectionDetail), (status = 404, body = crate::error::Problem)))]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<CollectionDetail>, ApiError> {
    let row = visible(&state, &current, id).await?;
    let items = items_of(&state, &current, &row).await?;
    Ok(Json(CollectionDetail {
        collection: collection(row, &items),
        items,
    }))
}

/// The collections a title is in (box sets and manual ones), for its page.
#[utoipa::path(operation_id = "item_collections", get, path = "/items/{id}/collections", tag = "items",
    params(("id" = i64, Path, description = "Item id")),
    responses((status = 200, body = Vec<Collection>), (status = 404, body = crate::error::Problem)))]
pub async fn of_item(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Vec<Collection>>, ApiError> {
    visible_item(&state, &current, id).await?;
    let rows: Vec<Row> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM collections WHERE id IN (SELECT collection_id FROM collection_items WHERE item_id = ?)
         ORDER BY name COLLATE NOCASE"
    )))
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    let mut list = Vec::new();
    for row in rows {
        let items = items_of(&state, &current, &row).await?;
        if row.kind != CollectionKind::Auto || items.len() >= BOX_SET_MIN {
            list.push(collection(row, &items));
        }
    }
    Ok(Json(list))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct NewCollection {
    pub name: String,
    pub summary: Option<String>,
    /// Makes it a smart collection, filled by these rules (within its library).
    pub rules: Option<SmartRules>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct CollectionChange {
    pub name: Option<String>,
    /// An empty text removes it.
    pub summary: Option<String>,
    /// A smart collection's new rules.
    pub rules: Option<SmartRules>,
}

fn checked_name(name: &str) -> Result<String, ApiError> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 200 {
        return Err(ApiError::BadRequest("name: 1 to 200 characters".into()));
    }
    Ok(name.to_owned())
}

fn checked_summary(summary: Option<&str>) -> Result<Option<String>, ApiError> {
    match summary.map(str::trim) {
        Some(s) if s.chars().count() > 5_000 => Err(ApiError::BadRequest(
            "summary: at most 5,000 characters".into(),
        )),
        Some("") | None => Ok(None),
        Some(s) => Ok(Some(s.to_owned())),
    }
}

/// Rules kept within `library`: its own titles, of its kind.
fn library_rules(
    mut rules: SmartRules,
    library: i64,
    kind: LibraryKind,
) -> Result<String, ApiError> {
    rules.libraries = vec![library];
    rules.kinds = vec![
        match kind {
            LibraryKind::Movies => "movie",
            LibraryKind::Shows => "show",
            _ => "video",
        }
        .into(),
    ];
    check_rules(&rules)
}

/// Makes a collection in a movie, show or video library (admins): smart with rules, else manual.
#[utoipa::path(operation_id = "create_collection", post, path = "/libraries/{id}/collections", tag = "items",
    params(("id" = i64, Path, description = "Library id")), request_body = NewCollection,
    responses((status = 201, body = Collection), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn create(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(input): ApiJson<NewCollection>,
) -> Result<(StatusCode, Json<Collection>), ApiError> {
    let library = visible_library(&state, &current, id).await?;
    if !matches!(
        library.kind,
        LibraryKind::Movies | LibraryKind::Shows | LibraryKind::Other
    ) {
        return Err(ApiError::BadRequest(
            "collections are for movie, show and video libraries".into(),
        ));
    }
    let name = checked_name(&input.name)?;
    let summary = checked_summary(input.summary.as_deref())?;
    let rules = input
        .rules
        .map(|r| library_rules(r, id, library.kind))
        .transpose()?;
    let kind = if rules.is_some() {
        CollectionKind::Smart
    } else {
        CollectionKind::Manual
    };
    let new: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO collections (library_id, name, summary, kind, rules, created_at) VALUES (?, ?, ?, ?, ?, {NOW}) RETURNING id"
    )))
    .bind(id)
    .bind(name)
    .bind(summary)
    .bind(kind)
    .bind(rules)
    .fetch_one(&state.db)
    .await?;
    let row = visible(&state, &current, new).await?;
    let items = items_of(&state, &current, &row).await?;
    Ok((StatusCode::CREATED, Json(collection(row, &items))))
}

/// Renames a collection, changes its summary or a smart one's rules (admins).
#[utoipa::path(operation_id = "update_collection", patch, path = "/collections/{id}", tag = "items",
    params(("id" = i64, Path, description = "Collection id")), request_body = CollectionChange,
    responses((status = 200, body = Collection), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn update(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(input): ApiJson<CollectionChange>,
) -> Result<Json<Collection>, ApiError> {
    let row = visible(&state, &current, id).await?;
    if let Some(name) = &input.name {
        sqlx::query("UPDATE collections SET name = ? WHERE id = ?")
            .bind(checked_name(name)?)
            .bind(id)
            .execute(&state.db)
            .await?;
    }
    if input.summary.is_some() {
        sqlx::query("UPDATE collections SET summary = ? WHERE id = ?")
            .bind(checked_summary(input.summary.as_deref())?)
            .bind(id)
            .execute(&state.db)
            .await?;
    }
    if let Some(rules) = input.rules {
        if row.kind != CollectionKind::Smart {
            return Err(ApiError::Conflict(
                "only a smart collection has rules".into(),
            ));
        }
        let library = visible_library(&state, &current, row.library_id).await?;
        sqlx::query("UPDATE collections SET rules = ? WHERE id = ?")
            .bind(library_rules(rules, row.library_id, library.kind)?)
            .bind(id)
            .execute(&state.db)
            .await?;
    }
    let row = visible(&state, &current, id).await?;
    let items = items_of(&state, &current, &row).await?;
    Ok(Json(collection(row, &items)))
}

/// Deletes a collection, never its titles (admins). A box set comes back when a film of it is refreshed.
#[utoipa::path(operation_id = "delete_collection", delete, path = "/collections/{id}", tag = "items",
    params(("id" = i64, Path, description = "Collection id")),
    responses((status = 204), (status = 404, body = crate::error::Problem)))]
pub async fn delete(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    visible(&state, &current, id).await?;
    sqlx::query("DELETE FROM collections WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Adds a title of its library to a manual collection, last (admins).
#[utoipa::path(operation_id = "add_to_collection", put, path = "/collections/{id}/items/{item}", tag = "items",
    params(("id" = i64, Path, description = "Collection id"), ("item" = i64, Path, description = "Item id")),
    responses((status = 204), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem), (status = 409, body = crate::error::Problem)))]
pub async fn add(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath((id, item)): ApiPath<(i64, i64)>,
) -> Result<StatusCode, ApiError> {
    let row = visible(&state, &current, id).await?;
    if row.kind != CollectionKind::Manual {
        return Err(ApiError::Conflict(
            "only a manual collection is filled by hand".into(),
        ));
    }
    let title = visible_item(&state, &current, item).await?;
    if title.library_id != row.library_id || title.parent_id.is_some() {
        return Err(ApiError::BadRequest(
            "a collection holds its library's movies, shows and videos".into(),
        ));
    }
    sqlx::query(
        "INSERT OR IGNORE INTO collection_items (collection_id, item_id, position)
         VALUES (?1, ?2, (SELECT coalesce(max(position), 0) + 1 FROM collection_items WHERE collection_id = ?1))",
    )
    .bind(id)
    .bind(item)
    .execute(&state.db)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Takes a title out of a manual collection (admins).
#[utoipa::path(operation_id = "remove_from_collection", delete, path = "/collections/{id}/items/{item}", tag = "items",
    params(("id" = i64, Path, description = "Collection id"), ("item" = i64, Path, description = "Item id")),
    responses((status = 204), (status = 404, body = crate::error::Problem), (status = 409, body = crate::error::Problem)))]
pub async fn remove(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath((id, item)): ApiPath<(i64, i64)>,
) -> Result<StatusCode, ApiError> {
    let row = visible(&state, &current, id).await?;
    if row.kind != CollectionKind::Manual {
        return Err(ApiError::Conflict(
            "only a manual collection is changed by hand".into(),
        ));
    }
    sqlx::query("DELETE FROM collection_items WHERE collection_id = ? AND item_id = ?")
        .bind(id)
        .bind(item)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Puts a film in its TMDB box set (made in its library if new), out of any other box set; empty
/// box sets go. Runs in the transaction that stores the film's details.
pub(crate) async fn set_box_set(
    tx: &mut sqlx::Transaction<'static, sqlx::Sqlite>,
    item_id: i64,
    set: Option<&(String, String)>,
) -> sqlx::Result<()> {
    sqlx::query(
        "DELETE FROM collection_items WHERE item_id = ?
         AND collection_id IN (SELECT id FROM collections WHERE kind = 'auto')",
    )
    .bind(item_id)
    .execute(&mut **tx)
    .await?;
    if let Some((tmdb_id, name)) = set {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "INSERT INTO collections (library_id, name, kind, tmdb_id, created_at)
             SELECT library_id, ?2, 'auto', ?3, {NOW} FROM items WHERE id = ?1
             ON CONFLICT (library_id, tmdb_id) WHERE tmdb_id IS NOT NULL DO UPDATE SET name = excluded.name"
        )))
        .bind(item_id)
        .bind(name)
        .bind(tmdb_id)
        .execute(&mut **tx)
        .await?;
        sqlx::query(
            "INSERT OR IGNORE INTO collection_items (collection_id, item_id)
             SELECT c.id, i.id FROM items i JOIN collections c ON c.library_id = i.library_id AND c.tmdb_id = ?2
             WHERE i.id = ?1",
        )
        .bind(item_id)
        .bind(tmdb_id)
        .execute(&mut **tx)
        .await?;
    }
    sqlx::query(
        "DELETE FROM collections WHERE kind = 'auto'
         AND NOT EXISTS (SELECT 1 FROM collection_items WHERE collection_id = collections.id)",
    )
    .execute(&mut **tx)
    .await?;
    Ok(())
}
