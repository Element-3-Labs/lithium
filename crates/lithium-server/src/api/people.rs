//! People: the movies and shows someone appears in, and their photo.

use std::collections::HashMap;

use axum::Json;
use axum::extract::State;
use axum::http::header;
use axum::response::{IntoResponse, Response};
use serde::Serialize;
use utoipa::ToSchema;

use crate::AppState;
use crate::api::items::{ImageQuery, Item, PERSON_PHOTO_URL, item_select};
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiPath, ApiQuery};
use crate::library::item_visible;
use crate::metadata::details::CreditRole;
use crate::metadata::images;

#[derive(Debug, Serialize, ToSchema)]
pub struct Person {
    pub id: i64,
    pub name: String,
    pub photo_url: Option<String>,
    /// Titles crediting the person that you can see, newest first.
    pub credits: Vec<PersonCredit>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct PersonCredit {
    pub item: Item,
    pub roles: Vec<PersonRole>,
}

#[derive(Debug, Clone, Serialize, ToSchema, sqlx::FromRow)]
pub struct PersonRole {
    pub role: CreditRole,
    /// Character played (actors); empty otherwise.
    pub character: String,
}

/// A person and the titles they appear in, within the libraries you can see.
#[utoipa::path(
    operation_id = "get_person",
    get,
    path = "/people/{id}",
    tag = "items",
    params(("id" = i64, Path, description = "Person id")),
    responses((status = 200, body = Person), (status = 404, body = crate::error::Problem))
)]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Person>, ApiError> {
    let person: Option<(String, Option<String>)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT p.name, {PERSON_PHOTO_URL} FROM people p WHERE p.id = ?"
    )))
    .bind(id)
    .fetch_optional(&state.db)
    .await?;
    let (name, photo_url) = person.ok_or(ApiError::NotFound)?;
    let items: Vec<Item> = sqlx::query_as(sqlx::AssertSqlSafe(item_select(&format!(
        "WHERE i.id IN (SELECT item_id FROM item_credits WHERE person_id = ?2) AND {}
         ORDER BY i.year IS NULL, i.year DESC, i.sort_title",
        item_visible("i", &current)
    ))))
    .bind(current.user.id)
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    if items.is_empty() {
        return Err(ApiError::NotFound);
    }
    let roles: Vec<(i64, CreditRole, String)> = sqlx::query_as(
        "SELECT item_id, role, character FROM item_credits WHERE person_id = ? ORDER BY position",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    let mut by_item: HashMap<i64, Vec<PersonRole>> = HashMap::new();
    for (item_id, role, character) in roles {
        by_item
            .entry(item_id)
            .or_default()
            .push(PersonRole { role, character });
    }
    let credits = items
        .into_iter()
        .map(|item| PersonCredit {
            roles: by_item.remove(&item.id).unwrap_or_default(),
            item,
        })
        .collect();
    Ok(Json(Person {
        id,
        name,
        photo_url,
        credits,
    }))
}

/// A person's photo, downloaded from the provider the first time it's asked for.
#[utoipa::path(
    operation_id = "get_person_photo",
    get,
    path = "/people/{id}/photo",
    tag = "items",
    params(("id" = i64, Path, description = "Person id"), ImageQuery),
    responses(
        (status = 200, description = "Photo (WebP or JPEG when resized)", content_type = "image/jpeg"),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn photo(
    State(state): State<AppState>,
    _current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiQuery(query): ApiQuery<ImageQuery>,
    headers: axum::http::HeaderMap,
) -> Result<Response, ApiError> {
    let row: Option<(Option<String>, Option<String>)> =
        sqlx::query_as("SELECT photo_source, photo FROM people WHERE id = ?")
            .bind(id)
            .fetch_optional(&state.db)
            .await?;
    let (source, photo) = row.ok_or(ApiError::NotFound)?;
    let dir = state.metadata.people_dir();
    let file = match photo {
        Some(file) => file,
        None => {
            let Some(file) =
                images::download(&state.metadata.http, &dir, id, "photo", source.as_deref())
                    .await?
            else {
                return Err(ApiError::NotFound);
            };
            sqlx::query("UPDATE people SET photo = ? WHERE id = ?")
                .bind(&file)
                .bind(id)
                .execute(&state.db)
                .await?;
            file
        }
    };
    let ffmpeg = images::wants_webp(&headers).then_some(state.transcoder.ffmpeg.as_path());
    let (path, content_type) = images::variant(&dir, id, &file, query.width, ffmpeg)
        .await?
        .ok_or(ApiError::NotFound)?;
    let bytes = tokio::fs::read(path).await.map_err(anyhow::Error::from)?;
    Ok((
        [
            (header::CONTENT_TYPE, content_type),
            (header::CACHE_CONTROL, "private, max-age=604800"),
            (header::VARY, "Accept"),
        ],
        bytes,
    )
        .into_response())
}
