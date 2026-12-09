//! Profile photos: uploaded as a raw image body, stored as a 512 px square JPEG in SQLite.

use std::io::Cursor;

use axum::body::Bytes;
use axum::extract::State;
use axum::extract::rejection::BytesRejection;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use sha2::{Digest, Sha256};

use crate::AppState;
use crate::auth::{CurrentUser, NOW, Role};
use crate::error::{ApiError, ApiPath};

/// Largest accepted upload.
pub const MAX_UPLOAD: usize = 10 * 1024 * 1024;
/// Side of the stored square.
const SIZE: u32 = 512;
/// Largest accepted source dimension, so a small file can't decode into a huge image.
const MAX_DIMENSION: u32 = 8000;

/// Decodes an uploaded image (`what`: "the photo"), refusing anything else and huge dimensions.
pub(crate) fn decode(bytes: &[u8], what: &str) -> Result<image::DynamicImage, ApiError> {
    let unreadable = || ApiError::BadRequest(format!("{what} must be a JPEG, PNG or WebP image"));
    let mut reader = image::ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| unreadable())?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(MAX_DIMENSION);
    limits.max_image_height = Some(MAX_DIMENSION);
    limits.max_alloc = Some(512 * 1024 * 1024);
    reader.limits(limits);
    reader.decode().map_err(|e| match e {
        image::ImageError::Limits(_) => ApiError::BadRequest(format!(
            "{what} must be at most {MAX_DIMENSION} pixels on each side"
        )),
        _ => unreadable(),
    })
}

/// Decodes, centre-crops to a square, resizes to at most [`SIZE`] and encodes a JPEG.
pub(crate) fn process(bytes: &[u8]) -> Result<Vec<u8>, ApiError> {
    let image = decode(bytes, "the photo")?;
    let side = image.width().min(image.height());
    let square = image.crop_imm(
        (image.width() - side) / 2,
        (image.height() - side) / 2,
        side,
        side,
    );
    let size = side.min(SIZE);
    let resized = square
        .resize_exact(size, size, image::imageops::FilterType::CatmullRom)
        .to_rgb8();
    let mut jpeg = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 85)
        .encode_image(&resized)
        .map_err(|e| ApiError::Internal(e.into()))?;
    Ok(jpeg)
}

async fn store(
    state: &AppState,
    user_id: i64,
    body: Result<Bytes, BytesRejection>,
) -> Result<StatusCode, ApiError> {
    let body = body.map_err(|e| ApiError::Rejected(e.status(), e.body_text()))?;
    if body.is_empty() {
        return Err(ApiError::BadRequest(
            "send the photo as the request body".into(),
        ));
    }
    let jpeg = tokio::task::spawn_blocking(move || process(&body))
        .await
        .map_err(|e| ApiError::Internal(e.into()))??;
    save(&mut *state.db.acquire().await?, user_id, jpeg).await?;
    crate::sync::stamp_avatar(state, user_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Stores a processed photo (from [`process`]).
pub(crate) async fn save(
    conn: &mut sqlx::SqliteConnection,
    user_id: i64,
    jpeg: Vec<u8>,
) -> Result<(), sqlx::Error> {
    let version: String = Sha256::digest(&jpeg)
        .iter()
        .take(8)
        .map(|b| format!("{b:02x}"))
        .collect();
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO user_avatars (user_id, image, version, updated_at) VALUES (?, ?, ?, {NOW})
         ON CONFLICT (user_id) DO UPDATE SET image = excluded.image, version = excluded.version,
                                             updated_at = excluded.updated_at"
    )))
    .bind(user_id)
    .bind(jpeg)
    .bind(version)
    .execute(conn)
    .await?;
    Ok(())
}

async fn remove(state: &AppState, user_id: i64) -> Result<StatusCode, ApiError> {
    sqlx::query("DELETE FROM user_avatars WHERE user_id = ?")
        .bind(user_id)
        .execute(&state.db)
        .await?;
    crate::sync::stamp_avatar(state, user_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Admins may change anyone's photo except the owner's (only the owner may).
async fn require_manage(state: &AppState, current: &CurrentUser, id: i64) -> Result<(), ApiError> {
    current.require_admin()?;
    let role: Option<(Role,)> = sqlx::query_as("SELECT role FROM users WHERE id = ?")
        .bind(id)
        .fetch_optional(&state.db)
        .await?;
    match role {
        None => Err(ApiError::NotFound),
        Some((Role::Owner,)) if current.user.role != Role::Owner => Err(ApiError::Forbidden),
        Some(_) => Ok(()),
    }
}

/// Sets the signed-in user's photo (JPEG, PNG or WebP body, up to 10 MB).
#[utoipa::path(
    operation_id = "set_my_avatar",
    put,
    path = "/me/avatar",
    tag = "me",
    request_body(content = Vec<u8>, content_type = "image/*", description = "JPEG, PNG or WebP"),
    responses(
        (status = 204, description = "Photo saved (cropped square, 512 px)"),
        (status = 400, body = crate::error::Problem),
        (status = 413, description = "Larger than 10 MB", body = crate::error::Problem),
    )
)]
pub async fn set_mine(
    State(state): State<AppState>,
    current: CurrentUser,
    body: Result<Bytes, BytesRejection>,
) -> Result<StatusCode, ApiError> {
    store(&state, current.user.id, body).await
}

/// Removes the signed-in user's photo.
#[utoipa::path(
    operation_id = "delete_my_avatar",
    delete,
    path = "/me/avatar",
    tag = "me",
    responses((status = 204, description = "Photo removed"))
)]
pub async fn delete_mine(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<StatusCode, ApiError> {
    remove(&state, current.user.id).await
}

/// Sets an account's photo (admins).
#[utoipa::path(
    operation_id = "set_user_avatar",
    put,
    path = "/users/{id}/avatar",
    tag = "users",
    params(("id" = i64, Path, description = "User id")),
    request_body(content = Vec<u8>, content_type = "image/*", description = "JPEG, PNG or WebP"),
    responses(
        (status = 204, description = "Photo saved"),
        (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
        (status = 413, body = crate::error::Problem),
    )
)]
pub async fn set_user(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    body: Result<Bytes, BytesRejection>,
) -> Result<StatusCode, ApiError> {
    require_manage(&state, &current, id).await?;
    store(&state, id, body).await
}

/// Removes an account's photo (admins).
#[utoipa::path(
    operation_id = "delete_user_avatar",
    delete,
    path = "/users/{id}/avatar",
    tag = "users",
    params(("id" = i64, Path, description = "User id")),
    responses(
        (status = 204, description = "Photo removed"),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn delete_user(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    require_manage(&state, &current, id).await?;
    remove(&state, id).await
}

/// An account's photo. Visible to the account itself, admins, other local accounts for
/// profiles on the shared device switcher, and everyone signed in for people who share what
/// they watch and have watched something (their Home → Top watched badges). Use the `avatar_url` from user responses: it carries
/// the version, so the image can be cached for good.
#[utoipa::path(
    operation_id = "get_user_avatar",
    get,
    path = "/users/{id}/avatar",
    tag = "users",
    params(("id" = i64, Path, description = "User id"), crate::api::items::ImageQuery),
    responses(
        (status = 200, description = "Square photo, 512 px or `width`'s bucket; WebP when `Accept` takes it, else JPEG", content_type = "image/jpeg"),
        (status = 304, description = "Not modified"),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    crate::error::ApiQuery(query): crate::error::ApiQuery<crate::api::items::ImageQuery>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let width = query
        .width
        .map(crate::metadata::images::bucket)
        .filter(|w| *w < SIZE);
    let webp = crate::metadata::images::wants_webp(&headers);
    // The upload (image, version), if any, and the email for Gravatar.
    type Row = (Option<Vec<u8>>, Option<String>, Option<String>);
    let row: Option<Row> = sqlx::query_as(
        "SELECT a.image, a.version, users.email FROM users LEFT JOIN user_avatars a ON a.user_id = users.id
         WHERE users.id = ?1 AND (?1 = ?2 OR ?3 OR coalesce(users.profile_of, users.id) = ?4
           OR (users.share_activity = 1 AND EXISTS (SELECT 1 FROM plays p WHERE p.user_id = ?1)))"
    )
    .bind(id)
    .bind(current.user.id)
    .bind(current.is_admin())
    // The family: the holder and their profiles see each other's photos.
    .bind(current.user.profile_of.unwrap_or(current.user.id))
    .fetch_optional(&state.db)
    .await?;
    let (image, version, email) = row.ok_or(ApiError::NotFound)?;
    let (Some(image), Some(version)) = (image, version) else {
        return gravatar(
            &state,
            email.as_deref().ok_or(ApiError::NotFound)?,
            width.unwrap_or(SIZE),
        )
        .await;
    };
    // Each size and format is its own representation.
    let etag = format!(
        "\"{version}-{}{}\"",
        width.unwrap_or(SIZE),
        if webp { "w" } else { "" }
    );
    let cache = [
        (header::ETAG, etag.clone()),
        (
            header::CACHE_CONTROL,
            "private, max-age=31536000, immutable".to_owned(),
        ),
        (header::VARY, "Accept".to_owned()),
    ];
    if headers
        .get(header::IF_NONE_MATCH)
        .is_some_and(|value| value.as_bytes() == etag.as_bytes())
    {
        return Ok((StatusCode::NOT_MODIFIED, cache).into_response());
    }
    let image = match width {
        Some(width) => tokio::task::spawn_blocking(move || {
            crate::library::artwork::compress(&image, width, 85)
        })
        .await
        .map_err(anyhow::Error::from)??,
        None => image,
    };
    let webp = match webp {
        true => crate::metadata::images::webp_bytes(&state.transcoder.ffmpeg, &image).await,
        false => None,
    };
    Ok(match webp {
        Some(webp) => (cache, [(header::CONTENT_TYPE, "image/webp")], webp).into_response(),
        None => (cache, [(header::CONTENT_TYPE, "image/jpeg")], image).into_response(),
    })
}

/// Gravatar's address for an email: SHA-256 of it trimmed and lowercased; 404 when it has none.
fn gravatar_url(email: &str, size: u32) -> String {
    let hash: String = Sha256::digest(email.trim().to_lowercase().as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    format!("https://gravatar.com/avatar/{hash}?s={size}&d=404")
}

/// The email's Gravatar, fetched by the server so clients never see the email's hash and
/// Gravatar never sees who looks. Kept a day: the URL doesn't change with the email.
async fn gravatar(state: &AppState, email: &str, size: u32) -> Result<Response, ApiError> {
    let response = state
        .metadata
        .http
        .client
        .get(gravatar_url(email, size))
        .send()
        .await
        .map_err(|_| ApiError::NotFound)?;
    if !response.status().is_success() {
        return Err(ApiError::NotFound);
    }
    let kind = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .filter(|v| v.starts_with("image/"))
        .unwrap_or("image/jpeg")
        .to_owned();
    let image = response.bytes().await.map_err(|_| ApiError::NotFound)?;
    Ok((
        [
            (header::CONTENT_TYPE, kind),
            (header::CACHE_CONTROL, "private, max-age=86400".to_owned()),
        ],
        image,
    )
        .into_response())
}

#[cfg(test)]
mod gravatar_tests {
    #[test]
    fn hashes_the_trimmed_lowercased_email() {
        // Gravatar's documented example: MyEmailAddress@example.com.
        assert_eq!(
            super::gravatar_url(" MyEmailAddress@example.com ", super::SIZE),
            "https://gravatar.com/avatar/84059b07d4be67b806386c0aad8070a23f18836bbaae342275dc0a83414c32ee?s=512&d=404"
        );
    }
}
