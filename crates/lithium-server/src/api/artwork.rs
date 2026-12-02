//! Colours of artwork the providers serve, for titles no library holds (hovering them tints the
//! page like a library title's palette does).

use axum::Json;
use axum::extract::State;
use axum::http::header;
use axum::response::IntoResponse;
use serde::Deserialize;
use utoipa::IntoParams;

use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiQuery};
use crate::metadata::palette::{self, Palette};

/// Image hosts the palette is computed for: the providers' artwork, nothing else (no requests
/// to the server's network on someone's behalf).
const HOSTS: [&str; 4] = [
    "image.tmdb.org",
    "static.tvmaze.com",
    "coverartarchive.org",
    "archive.org",
];
/// Larger artwork is refused.
const MAX_BYTES: usize = 10 * 1024 * 1024;

/// Whether `url` is an https image from a provider's host (or a subdomain of `archive.org`,
/// where Cover Art Archive redirects).
fn allowed(url: &reqwest::Url) -> bool {
    url.scheme() == "https"
        && url
            .host_str()
            .is_some_and(|host| HOSTS.contains(&host) || host.ends_with(".archive.org"))
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct PaletteQuery {
    /// An https image URL from TMDB, TVmaze or Cover Art Archive.
    pub url: String,
}

/// The palette (background, accent, text) of a provider's image.
#[utoipa::path(get, path = "/artwork/palette", operation_id = "artwork_palette", tag = "items",
    params(PaletteQuery),
    responses((status = 200, body = Palette), (status = 400, body = crate::error::Problem)))]
pub async fn palette(
    State(_state): State<AppState>,
    _current: CurrentUser,
    ApiQuery(query): ApiQuery<PaletteQuery>,
) -> Result<impl IntoResponse, ApiError> {
    let url = reqwest::Url::parse(&query.url)
        .ok()
        .filter(allowed)
        .ok_or_else(|| {
            ApiError::BadRequest("only provider artwork (TMDB, TVmaze, Cover Art Archive)".into())
        })?;
    // Redirects are followed only to allowed hosts.
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() < 5 && allowed(attempt.url()) {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .build()
        .map_err(anyhow::Error::from)?;
    let response = client
        .get(url)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|e| ApiError::BadRequest(format!("cannot fetch the image: {e}")))?;
    if response
        .content_length()
        .is_some_and(|n| n as usize > MAX_BYTES)
    {
        return Err(ApiError::BadRequest("the image is too large".into()));
    }
    let bytes = response.bytes().await.map_err(anyhow::Error::from)?;
    if bytes.len() > MAX_BYTES {
        return Err(ApiError::BadRequest("the image is too large".into()));
    }
    let palette: Palette = tokio::task::spawn_blocking(move || -> anyhow::Result<Palette> {
        let image = image::load_from_memory(&bytes)?;
        Ok(palette::from_pixels(
            image.thumbnail(48, 72).to_rgb8().pixels().map(|p| p.0),
        ))
    })
    .await
    .map_err(anyhow::Error::from)?
    .map_err(|_| ApiError::BadRequest("not an image".into()))?;
    // Artwork doesn't change: browsers keep the answer for a day.
    Ok((
        [(header::CACHE_CONTROL, "private, max-age=86400")],
        Json(palette),
    ))
}

#[cfg(test)]
mod tests {
    use super::allowed;

    #[test]
    fn only_provider_artwork_over_https() {
        let ok = |u: &str| allowed(&reqwest::Url::parse(u).unwrap());
        assert!(ok("https://image.tmdb.org/t/p/w342/a.jpg"));
        assert!(ok("https://ia800.us.archive.org/x/y.jpg"));
        assert!(!ok("http://image.tmdb.org/t/p/w342/a.jpg"));
        assert!(!ok("https://127.0.0.1/a.jpg"));
        assert!(!ok("https://image.tmdb.org.evil.example/a.jpg"));
        assert!(!ok("https://notarchive.org/a.jpg"));
    }
}
