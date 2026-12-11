//! Serves the web UI build (static files + single-page-app fallback).

use std::convert::Infallible;
use std::path::{Path, PathBuf};

use axum::Router;
use axum::extract::Request;
use axum::http::{HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use tower::{ServiceExt, service_fn};
use tower_http::services::{ServeDir, ServeFile};

const NOT_INSTALLED: &str = "Web UI not installed. Build apps/web (pnpm build:ui) and point --ui-dir (LITHIUM_UI_DIR) at it.";

/// Adds the web UI as the fallback for every path the API does not handle.
pub fn mount(app: Router, ui_dir: Option<&Path>) -> Router {
    let Some(dir) = ui_dir.filter(|dir| dir.join("index.html").is_file()) else {
        if let Some(dir) = ui_dir {
            tracing::warn!(path = %dir.display(), "no index.html in web UI directory; UI disabled");
        }
        return app.fallback(|| async { (StatusCode::NOT_FOUND, NOT_INSTALLED) });
    };

    let index = dir.join("index.html");
    let spa = service_fn(move |request: Request| {
        let index = index.clone();
        async move { Ok::<_, Infallible>(spa_fallback(request, index).await) }
    });
    // Directories never redirect to a trailing slash: client-side routes (even ones a build
    // pre-rendered as folders) always get the root index.html through the fallback.
    app.fallback_service(
        ServeDir::new(dir)
            .append_index_html_on_directories(false)
            .fallback(spa)
            .map_response(revalidate_pages),
    )
}

/// Pages are checked again on every load (cheaply, by their ETag): otherwise a browser, and a
/// home-screen web app above all, keeps running an old build for hours after an update. The
/// assets they load have a new name with each build, so they cache as usual.
fn revalidate_pages<B>(mut response: axum::http::Response<B>) -> axum::http::Response<B> {
    let html = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.starts_with("text/html"));
    if html {
        response
            .headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    }
    response
}

/// Client-side routes (no file extension) get `index.html`; missing files get 404.
async fn spa_fallback(request: Request, index: PathBuf) -> Response {
    let last_segment = request.uri().path().rsplit('/').next().unwrap_or_default();
    let is_page =
        matches!(*request.method(), Method::GET | Method::HEAD) && !last_segment.contains('.');
    if !is_page {
        return StatusCode::NOT_FOUND.into_response();
    }
    match ServeFile::new(index).oneshot(request).await {
        Ok(response) => response.into_response(),
        Err(never) => match never {},
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pages_revalidate_and_assets_cache() {
        let page = axum::http::Response::builder()
            .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
            .body(())
            .unwrap();
        assert_eq!(
            revalidate_pages(page).headers()[header::CACHE_CONTROL],
            "no-cache"
        );
        let script = axum::http::Response::builder()
            .header(header::CONTENT_TYPE, "text/javascript")
            .body(())
            .unwrap();
        assert!(
            revalidate_pages(script)
                .headers()
                .get(header::CACHE_CONTROL)
                .is_none()
        );
    }
}
