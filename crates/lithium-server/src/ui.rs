//! Serves the web UI build (static files + single-page-app fallback).

use std::convert::Infallible;
use std::path::{Path, PathBuf};

use axum::Router;
use axum::extract::Request;
use axum::http::{Method, StatusCode};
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
            .fallback(spa),
    )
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
