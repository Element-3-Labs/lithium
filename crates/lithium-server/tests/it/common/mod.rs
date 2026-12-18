use axum::Router;
use axum::body::Body;
use axum::http::{Method, Request, Response, StatusCode, header};
use http_body_util::BodyExt;
use lithium_server::AppState;
use serde_json::{Value, json};
use tempfile::TempDir;
use tower::ServiceExt;

pub const PASSWORD: &str = "correct horse battery";

/// Progress is kept from the first second, for tests whose films last seconds (a real server keeps
/// it past 2 minutes). Each test is its own process, so this one alone sees it.
pub fn keep_progress_of_short_films() {
    // SAFETY: called first in the test, before the server starts and while no other thread reads the environment.
    unsafe { std::env::set_var("LITHIUM_RESUME_SECONDS", "0") };
}

/// App state backed by a fresh temp data directory (kept alive by the returned guard).
/// Metadata providers point at a closed local port, so tests never reach the internet.
pub async fn state() -> (AppState, TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::open_with(dir.path(), offline_providers())
        .await
        .unwrap();
    (state, dir)
}

/// Every provider at a closed local port.
pub fn offline_providers() -> lithium_server::metadata::ProviderUrls {
    let offline = "http://127.0.0.1:9".to_owned();
    lithium_server::metadata::ProviderUrls {
        tmdb_api: offline.clone(),
        tmdb_images: offline.clone(),
        tvmaze_api: offline.clone(),
        musicbrainz_api: offline.clone(),
        cover_art: offline.clone(),
        tvdb_api: offline.clone(),
        omdb_api: offline.clone(),
        opensubtitles_api: offline,
        listenbrainz_api: "http://127.0.0.1:9".into(),
        lrclib_api: "http://127.0.0.1:9".into(),
        trakt_api: "http://127.0.0.1:9".into(),
        simkl_api: "http://127.0.0.1:9".into(),
        letterboxd: "http://127.0.0.1:9".into(),
        radio_browser: "http://127.0.0.1:9".into(),
        sonic_model: "http://127.0.0.1:9".into(),
        hugging_face: "http://127.0.0.1:9".into(),
        lastfm_api: "http://127.0.0.1:9".into(),
        lastfm_auth: "http://127.0.0.1:9".into(),
    }
}

/// Sends a request with an optional bearer token and JSON body.
pub async fn call(
    app: &Router,
    method: Method,
    uri: &str,
    token: Option<&str>,
    body: Option<Value>,
) -> Response<Body> {
    let mut request = Request::builder().method(method).uri(uri);
    if let Some(token) = token {
        request = request.header(header::AUTHORIZATION, format!("Bearer {token}"));
    }
    let request = match body {
        Some(body) => request
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(body.to_string())),
        None => request.body(Body::empty()),
    };
    app.clone().oneshot(request.unwrap()).await.unwrap()
}

/// A GET with a token and an `Accept` header, as a browser asks for an image.
pub async fn get_accepting(app: &Router, uri: &str, token: &str, accept: &str) -> Response<Body> {
    let request = Request::builder()
        .uri(uri)
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .header(header::ACCEPT, accept)
        .body(Body::empty())
        .unwrap();
    app.clone().oneshot(request).await.unwrap()
}

/// Whether the `ffmpeg` on PATH (the tests' default) can make WebP: without libwebp the
/// server sends JPEG.
pub fn ffmpeg_has_webp() -> bool {
    std::process::Command::new("ffmpeg")
        .args(["-hide_banner", "-encoders"])
        .output()
        .is_ok_and(|o| String::from_utf8_lossy(&o.stdout).contains("libwebp"))
}

pub async fn get(app: &Router, uri: &str) -> Response<Body> {
    call(app, Method::GET, uri, None, None).await
}

pub async fn text(response: Response<Body>) -> String {
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    String::from_utf8(bytes.to_vec()).unwrap()
}

pub async fn text_bytes(response: Response<Body>) -> Vec<u8> {
    response
        .into_body()
        .collect()
        .await
        .unwrap()
        .to_bytes()
        .to_vec()
}

pub async fn json(response: Response<Body>) -> Value {
    serde_json::from_str(&text(response).await).unwrap()
}

/// Runs first-run setup with owner `owner` and returns its token.
pub async fn setup_owner(app: &Router) -> String {
    let body = json!({ "username": "owner", "display_name": "Owner", "password": PASSWORD });
    let response = call(app, Method::POST, "/api/v1/setup", None, Some(body)).await;
    assert_eq!(response.status(), StatusCode::OK);
    json(response).await["token"].as_str().unwrap().to_owned()
}

/// Signs in and returns the token.
pub async fn login(app: &Router, username: &str, password: &str) -> String {
    let body = json!({ "username": username, "password": password });
    let response = call(app, Method::POST, "/api/v1/auth/login", None, Some(body)).await;
    assert_eq!(response.status(), StatusCode::OK, "login {username}");
    json(response).await["token"].as_str().unwrap().to_owned()
}

/// Creates an account with `role` (as `admin_token`) and returns (id, token).
pub async fn create_user(
    app: &Router,
    admin_token: &str,
    username: &str,
    role: &str,
) -> (i64, String) {
    let body = json!({ "username": username, "display_name": username, "password": PASSWORD, "role": role });
    let response = call(
        app,
        Method::POST,
        "/api/v1/users",
        Some(admin_token),
        Some(body),
    )
    .await;
    assert_eq!(response.status(), StatusCode::CREATED);
    let id = json(response).await["id"].as_i64().unwrap();
    (id, login(app, username, PASSWORD).await)
}

/// Creates a library of `kind` over `folder` (as `token`) and returns it.
pub async fn create_library(
    app: &Router,
    token: &str,
    kind: &str,
    folder: &std::path::Path,
) -> Value {
    let body = json!({ "name": format!("My {kind}"), "kind": kind, "folders": [folder] });
    let response = call(
        app,
        Method::POST,
        "/api/v1/libraries",
        Some(token),
        Some(body),
    )
    .await;
    assert_eq!(response.status(), StatusCode::CREATED);
    json(response).await
}

/// Status of `GET /api/v1/me` with `token`.
pub async fn me_status(app: &Router, token: &str) -> StatusCode {
    call(app, Method::GET, "/api/v1/me", Some(token), None)
        .await
        .status()
}

/// Writes a 2-second 320x240 H.264/AAC MP4 at `path` with ffmpeg. `false` (test should skip) without ffmpeg.
pub fn sample_video(path: &std::path::Path) -> bool {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let status = std::process::Command::new("ffmpeg")
        .args([
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "testsrc=duration=2:size=320x240:rate=24",
        ])
        .args(["-f", "lavfi", "-i", "sine=frequency=440:duration=2"])
        .args([
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-shortest",
        ])
        .arg(path)
        .status();
    match status {
        Ok(status) => {
            assert!(status.success(), "ffmpeg failed to generate the sample");
            true
        }
        Err(_) => {
            eprintln!("ffmpeg not found; skipping media test");
            false
        }
    }
}
