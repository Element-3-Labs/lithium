//! The logo that bounces in the full-screen player for music without a cover: the server's own
//! (uploaded by an admin), else the apps show Lithium's.

use std::io::Cursor;

use axum::Json;
use axum::body::Bytes;
use axum::extract::State;
use axum::extract::rejection::BytesRejection;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::Serialize;
use sha2::{Digest, Sha256};
use sqlx::types::Json as DbJson;
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::{Admin, CurrentUser};
use crate::error::ApiError;
use crate::metadata::palette::{self, Palette};

/// Longest side of the stored logo.
const SIZE: u32 = 512;
/// Alpha (of 255) from which a pixel shows.
const SHOWS: u8 = 16;

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct PlayerLogo {
    /// Where to fetch it, with its version. Carries transparency (PNG).
    pub url: String,
    pub width: i64,
    pub height: i64,
    /// Its own colours, for the player around it.
    #[schema(value_type = Palette)]
    pub colors: DbJson<Palette>,
}

/// Decodes a logo, cuts it to what shows (it bounces on its edges) and encodes a PNG of at most
/// [`SIZE`] a side: the PNG, its width, its height and its colours.
fn process(bytes: &[u8]) -> Result<(Vec<u8>, u32, u32, Palette), ApiError> {
    let image = super::avatars::decode(bytes, "the logo")?.to_rgba8();
    let (mut left, mut top, mut right, mut bottom) = (u32::MAX, u32::MAX, 0, 0);
    for (x, y, pixel) in image.enumerate_pixels() {
        if pixel[3] >= SHOWS {
            (left, right) = (left.min(x), right.max(x));
            (top, bottom) = (top.min(y), bottom.max(y));
        }
    }
    if left == u32::MAX {
        return Err(ApiError::BadRequest(
            "the logo is fully transparent: nothing would show".into(),
        ));
    }
    let cut = image::DynamicImage::ImageRgba8(image).crop_imm(
        left,
        top,
        right - left + 1,
        bottom - top + 1,
    );
    let logo = if cut.width().max(cut.height()) > SIZE {
        cut.resize(SIZE, SIZE, image::imageops::FilterType::CatmullRom)
    } else {
        cut
    };
    let colors = palette::from_logo(
        logo.to_rgba8()
            .pixels()
            .filter(|p| p[3] >= 128)
            .map(|p| [p[0], p[1], p[2]]),
    );
    let mut png = Vec::new();
    logo.write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png)
        .map_err(|e| ApiError::Internal(e.into()))?;
    Ok((png, logo.width(), logo.height(), colors))
}

async fn read(state: &AppState) -> Result<Option<PlayerLogo>, ApiError> {
    Ok(sqlx::query_as(
        "SELECT '/api/v1/player/logo/image?v=' || version AS url, width, height, colors FROM player_logo",
    )
    .fetch_optional(&state.db)
    .await?)
}

/// The server's own logo for the full-screen player, `null` when it uses Lithium's.
#[utoipa::path(
    operation_id = "get_player_logo",
    get,
    path = "/player/logo",
    tag = "playback",
    responses((status = 200, body = Option<PlayerLogo>))
)]
pub async fn get(
    State(state): State<AppState>,
    _: CurrentUser,
) -> Result<Json<Option<PlayerLogo>>, ApiError> {
    Ok(Json(read(&state).await?))
}

/// Sets the logo that bounces in the full-screen player for music without a cover (JPEG, PNG or
/// WebP body, up to 10 MB; transparent margins are cut).
#[utoipa::path(
    operation_id = "set_player_logo",
    put,
    path = "/player/logo",
    tag = "settings",
    request_body(content = Vec<u8>, content_type = "image/*", description = "JPEG, PNG or WebP"),
    responses(
        (status = 200, body = Option<PlayerLogo>),
        (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 413, description = "Larger than 10 MB", body = crate::error::Problem),
    )
)]
pub async fn set(
    State(state): State<AppState>,
    _: Admin,
    body: Result<Bytes, BytesRejection>,
) -> Result<Json<Option<PlayerLogo>>, ApiError> {
    let body = body.map_err(|e| ApiError::Rejected(e.status(), e.body_text()))?;
    if body.is_empty() {
        return Err(ApiError::BadRequest(
            "send the logo as the request body".into(),
        ));
    }
    let (png, width, height, colors) = tokio::task::spawn_blocking(move || process(&body))
        .await
        .map_err(|e| ApiError::Internal(e.into()))??;
    let version: String = Sha256::digest(&png)
        .iter()
        .take(8)
        .map(|b| format!("{b:02x}"))
        .collect();
    sqlx::query(
        "INSERT OR REPLACE INTO player_logo (id, image, version, width, height, colors) VALUES (1, ?, ?, ?, ?, ?)",
    )
    .bind(png)
    .bind(version)
    .bind(width)
    .bind(height)
    .bind(DbJson(colors))
    .execute(&state.db)
    .await?;
    Ok(Json(read(&state).await?))
}

/// Goes back to Lithium's logo in the full-screen player.
#[utoipa::path(
    operation_id = "delete_player_logo",
    delete,
    path = "/player/logo",
    tag = "settings",
    responses(
        (status = 204, description = "Logo removed"),
        (status = 403, body = crate::error::Problem),
    )
)]
pub async fn delete(State(state): State<AppState>, _: Admin) -> Result<StatusCode, ApiError> {
    sqlx::query("DELETE FROM player_logo")
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// The logo itself. Its `url` carries the version, so it can be cached for good.
#[utoipa::path(
    operation_id = "get_player_logo_image",
    get,
    path = "/player/logo/image",
    tag = "playback",
    responses(
        (status = 200, description = "PNG, at most 512 px a side", content_type = "image/png"),
        (status = 304, description = "Not modified"),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn image(
    State(state): State<AppState>,
    _: CurrentUser,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let (image, version): (Vec<u8>, String) =
        sqlx::query_as("SELECT image, version FROM player_logo")
            .fetch_optional(&state.db)
            .await?
            .ok_or(ApiError::NotFound)?;
    let etag = format!("\"{version}\"");
    let cache = [
        (header::ETAG, etag.clone()),
        (
            header::CACHE_CONTROL,
            "private, max-age=31536000, immutable".to_owned(),
        ),
    ];
    if headers
        .get(header::IF_NONE_MATCH)
        .is_some_and(|value| value.as_bytes() == etag.as_bytes())
    {
        return Ok((StatusCode::NOT_MODIFIED, cache).into_response());
    }
    Ok((cache, [(header::CONTENT_TYPE, "image/png")], image).into_response())
}
