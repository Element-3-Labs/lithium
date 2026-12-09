use crate::common;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::Router;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use common::{call, create_user, json, setup_owner};
use lithium_server::metadata::ProviderUrls;
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};
use tempfile::TempDir;

type Log = Arc<Mutex<Vec<String>>>;

#[derive(Clone)]
struct Mock {
    base: String,
    log: Log,
}

fn authorized(headers: &HeaderMap) -> bool {
    headers.get("api-key").is_some_and(|k| k == "key")
        && headers
            .get("user-agent")
            .is_some_and(|u| u.to_str().unwrap().starts_with("Lithium v"))
}

async fn login(State(mock): State<Mock>, headers: HeaderMap, body: axum::Json<Value>) -> Response {
    if !authorized(&headers) || body["password"] != "pass" {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    mock.log.lock().unwrap().push("login".into());
    axum::Json(json!({ "token": "tok" })).into_response()
}

async fn search(
    State(mock): State<Mock>,
    headers: HeaderMap,
    Query(q): Query<HashMap<String, String>>,
) -> Response {
    if !authorized(&headers) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    mock.log.lock().unwrap().push(format!(
        "search languages={} hash={} imdb={}",
        q.get("languages").map_or("", String::as_str),
        q.contains_key("moviehash"),
        q.get("imdb_id").map_or("", String::as_str),
    ));
    let data = if q.get("languages").map(String::as_str) == Some("fr") {
        json!([
            { "attributes": { "language": "fr", "download_count": 900, "moviehash_match": false, "release": "Popular", "files": [{ "file_id": 12 }] } },
            { "attributes": { "language": "fr", "download_count": 5, "moviehash_match": q.contains_key("moviehash"), "release": "Exact", "files": [{ "file_id": 11 }] } },
        ])
    } else {
        json!([])
    };
    axum::Json(json!({ "data": data })).into_response()
}

async fn download(
    State(mock): State<Mock>,
    headers: HeaderMap,
    body: axum::Json<Value>,
) -> Response {
    if !authorized(&headers) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let bearer = headers
        .get("authorization")
        .map(|a| a.to_str().unwrap().to_owned());
    mock.log.lock().unwrap().push(format!(
        "download {} {}",
        body["file_id"],
        bearer.unwrap_or_default()
    ));
    if body["file_id"] == 13 {
        return (
            StatusCode::NOT_ACCEPTABLE,
            "You have downloaded your allowed 20 subtitles",
        )
            .into_response();
    }
    axum::Json(json!({ "link": format!("{}/file/{}", mock.base, body["file_id"]) })).into_response()
}

async fn file(Path(id): Path<String>) -> String {
    format!("1\n00:00:01,000 --> 00:00:02,000\nSous-titre {id}\n")
}

pub async fn mock() -> (String, Log) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let log = Log::default();
    let state = Mock {
        base: base.clone(),
        log: Arc::clone(&log),
    };
    let app = Router::new()
        .route("/login", post(login))
        .route("/subtitles", get(search))
        .route("/download", post(download))
        .route("/file/{id}", get(file))
        .with_state(state);
    tokio::spawn(axum::serve(listener, app).into_future());
    (base, log)
}

struct Fixture {
    app: Router,
    state: AppState,
    token: String,
    file_id: i64,
    log: Log,
    media: TempDir,
    _data: TempDir,
}

async fn fixture() -> Fixture {
    let (base, log) = mock().await;
    let offline = "http://127.0.0.1:9".to_owned();
    let urls = ProviderUrls {
        tmdb_api: offline.clone(),
        tmdb_images: offline.clone(),
        tvmaze_api: offline.clone(),
        musicbrainz_api: offline.clone(),
        cover_art: offline.clone(),
        tvdb_api: offline.clone(),
        omdb_api: offline,
        opensubtitles_api: base,
        listenbrainz_api: "http://127.0.0.1:9".into(),
        lrclib_api: "http://127.0.0.1:9".into(),
        radio_browser: "http://127.0.0.1:9".into(),
        lastfm_api: "http://127.0.0.1:9".into(),
        lastfm_auth: "http://127.0.0.1:9".into(),
    };
    let data = tempfile::tempdir().unwrap();
    let state = AppState::open_with(data.path(), urls).await.unwrap();
    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;
    let media = tempfile::tempdir().unwrap();
    std::fs::write(media.path().join("Movie (2010).mkv"), vec![7u8; 300_000]).unwrap();
    let body = json!({ "name": "Movies", "kind": "movies", "folders": [media.path()] });
    let library = json(
        call(
            &app,
            Method::POST,
            "/api/v1/libraries",
            Some(&token),
            Some(body),
        )
        .await,
    )
    .await;
    state
        .scanner
        .wait_idle(library["id"].as_i64().unwrap())
        .await;
    let file_id = sqlx::query_scalar("SELECT id FROM media_files")
        .fetch_one(&state.db)
        .await
        .unwrap();
    Fixture {
        app,
        state,
        token,
        file_id,
        log,
        media,
        _data: data,
    }
}

impl Fixture {
    async fn send(&self, method: Method, uri: &str, body: Option<Value>) -> (StatusCode, Value) {
        let response = call(&self.app, method, uri, Some(&self.token), body).await;
        let status = response.status();
        (
            status,
            serde_json::from_str(&common::text(response).await).unwrap_or(Value::Null),
        )
    }
}

#[tokio::test]
async fn subtitles_are_found_by_hash_downloaded_to_the_server_and_removed() {
    let f = fixture().await;
    let search = format!("/api/v1/files/{}/subtitles/search?language=fre", f.file_id);
    let (status, problem) = f.send(Method::GET, &search, None).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "no key yet");
    assert!(
        problem["detail"]
            .as_str()
            .unwrap()
            .contains("Settings → Subtitles")
    );

    let settings = json!({ "api_key": "key", "username": "me", "password": "pass", "languages": ["fr", "eng"] });
    let (status, saved) = f
        .send(Method::PUT, "/api/v1/settings/subtitles", Some(settings))
        .await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    assert_eq!(
        saved,
        json!({ "api_key_set": true, "username": "me", "password_set": true, "languages": ["fre", "eng"] })
    );
    let (status, _) = f
        .send(
            Method::PUT,
            "/api/v1/settings/subtitles",
            Some(json!({ "languages": ["klingon"] })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (status, found) = f.send(Method::GET, &search, None).await;
    assert_eq!(status, StatusCode::OK, "{found}");
    assert_eq!(
        found[0]["provider_file_id"], "11",
        "the exact match comes first: {found}"
    );
    assert_eq!(found[0]["exact"], true);
    assert_eq!(found[0]["language"], "fre");
    assert!(
        f.log
            .lock()
            .unwrap()
            .iter()
            .any(|l| l == "search languages=fr hash=true imdb=")
    );

    let before: Vec<_> = std::fs::read_dir(f.media.path())
        .unwrap()
        .map(|e| e.unwrap().file_name())
        .collect();
    let uri = format!("/api/v1/files/{}/subtitles", f.file_id);
    let (status, saved) = f
        .send(
            Method::POST,
            &uri,
            Some(json!({ "provider_file_id": "11", "language": "fre", "release": "Exact" })),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{saved}");
    assert_eq!(saved["language"], "fre");
    assert!(
        f.log
            .lock()
            .unwrap()
            .iter()
            .any(|l| l == "download 11 Bearer tok"),
        "{:?}",
        f.log.lock().unwrap()
    );
    let after: Vec<_> = std::fs::read_dir(f.media.path())
        .unwrap()
        .map(|e| e.unwrap().file_name())
        .collect();
    assert_eq!(before, after, "nothing is written next to the media");

    let (_, list) = f.send(Method::GET, &uri, None).await;
    assert_eq!(list.as_array().unwrap().len(), 1);
    let stored: String = sqlx::query_scalar("SELECT path FROM subtitles")
        .fetch_one(&f.state.db)
        .await
        .unwrap();
    assert!(
        std::fs::read_to_string(&stored)
            .unwrap()
            .contains("Sous-titre 11")
    );

    let (status, problem) = f
        .send(
            Method::POST,
            &uri,
            Some(json!({ "provider_file_id": "13", "language": "fre" })),
        )
        .await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS, "{problem}");

    let remove = format!("{uri}/{}", saved["id"]);
    assert_eq!(
        f.send(Method::DELETE, &remove, None).await.0,
        StatusCode::NO_CONTENT
    );
    assert!(!std::path::Path::new(&stored).exists());
    assert_eq!(
        f.send(Method::DELETE, &remove, None).await.0,
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn subtitle_settings_are_admin_only_and_files_need_access() {
    let f = fixture().await;
    let (_, user) = create_user(&f.app, &f.token, "sam", "user").await;
    let response = call(
        &f.app,
        Method::GET,
        "/api/v1/settings/subtitles",
        Some(&user),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    // Sam was given no library.
    let uri = format!("/api/v1/files/{}/subtitles", f.file_id);
    let response = call(&f.app, Method::GET, &uri, Some(&user), None).await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
}
