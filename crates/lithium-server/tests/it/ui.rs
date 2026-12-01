use crate::common;

use axum::Router;
use axum::http::{StatusCode, header};
use common::{get, text};
use lithium_server::build_router;
use tempfile::TempDir;

const INDEX: &str = "<!doctype html><title>Lithium</title>";

/// App serving a temp UI build with `index.html` and `assets/app.js`.
async fn app_with_ui() -> (Router, TempDir, TempDir) {
    let ui = tempfile::tempdir().unwrap();
    std::fs::write(ui.path().join("index.html"), INDEX).unwrap();
    std::fs::create_dir(ui.path().join("assets")).unwrap();
    std::fs::write(ui.path().join("assets/app.js"), "console.log(1)").unwrap();
    let (state, data) = common::state().await;
    (build_router(state, Some(ui.path())), ui, data)
}

#[tokio::test]
async fn serves_index_and_assets() {
    let (app, _ui, _data) = app_with_ui().await;

    let root = get(&app, "/").await;
    assert_eq!(root.status(), StatusCode::OK);
    assert_eq!(text(root).await, INDEX);

    let asset = get(&app, "/assets/app.js").await;
    assert_eq!(asset.status(), StatusCode::OK);
    let content_type = asset.headers()[header::CONTENT_TYPE].to_str().unwrap();
    assert!(content_type.contains("javascript"), "{content_type}");
}

#[tokio::test]
async fn client_routes_fall_back_to_index() {
    let (app, _ui, _data) = app_with_ui().await;
    for uri in ["/libraries/42", "/settings", "/users/7/edit"] {
        let response = get(&app, uri).await;
        assert_eq!(response.status(), StatusCode::OK, "{uri}");
        assert_eq!(text(response).await, INDEX, "{uri}");
    }
}

#[tokio::test]
async fn missing_asset_is_404() {
    let (app, _ui, _data) = app_with_ui().await;
    let response = get(&app, "/assets/missing.js").await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn api_is_never_shadowed_by_the_ui() {
    let (app, _ui, _data) = app_with_ui().await;

    let unknown = get(&app, "/api/v1/unknown").await;
    assert_eq!(unknown.status(), StatusCode::NOT_FOUND);
    assert_eq!(
        unknown.headers()[header::CONTENT_TYPE],
        "application/problem+json"
    );

    assert_eq!(get(&app, "/api/v1/health").await.status(), StatusCode::OK);
}

#[tokio::test]
async fn without_ui_non_api_paths_say_not_installed() {
    let (state, _data) = common::state().await;
    let empty = tempfile::tempdir().unwrap();

    for ui_dir in [None, Some(empty.path())] {
        let app = build_router(state.clone(), ui_dir);
        let response = get(&app, "/").await;
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
        assert!(text(response).await.contains("Web UI not installed"));
        assert_eq!(get(&app, "/api/v1/health").await.status(), StatusCode::OK);
    }
}

#[tokio::test]
async fn prerendered_route_folders_do_not_redirect() {
    let (app, ui, _data) = app_with_ui().await;
    std::fs::create_dir(ui.path().join("login")).unwrap();
    std::fs::write(ui.path().join("login/index.html"), "prerendered").unwrap();
    for uri in ["/login", "/login/", "/"] {
        let response = get(&app, uri).await;
        assert_eq!(response.status(), StatusCode::OK, "{uri}");
        assert_eq!(
            text(response).await,
            INDEX,
            "{uri} must get the root index.html"
        );
    }
}
