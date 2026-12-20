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
        trakt_api: "http://127.0.0.1:9".into(),
        simkl_api: "http://127.0.0.1:9".into(),
        letterboxd: "http://127.0.0.1:9".into(),
        radio_browser: "http://127.0.0.1:9".into(),
        sonic_model: "http://127.0.0.1:9".into(),
        hugging_face: "http://127.0.0.1:9".into(),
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

/// A 100 s film whose audio speaks (a tone) where `lines` say, and its subtitle file next to it,
/// timed `early` seconds before the voices.
fn film_with_subtitle(dir: &std::path::Path, early: f64) -> bool {
    let mut lines = Vec::new();
    let (mut at, mut n) = (3.0f64, 0u32);
    while at < 90.0 {
        let long = 1.0 + f64::from(n * 7 % 5) * 0.6;
        lines.push((at, at + long));
        at += long + 0.8 + f64::from(n * 13 % 7) * 0.9;
        n += 1;
    }
    let spoken: Vec<String> = lines
        .iter()
        .map(|(a, b)| format!("between(t,{a:.2},{b:.2})"))
        .collect();
    let made = std::process::Command::new("ffmpeg")
        .args([
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=black:s=160x90:d=100:r=10",
        ])
        .args(["-f", "lavfi", "-i", "sine=frequency=300:duration=100"])
        .args([
            "-af",
            &format!("volume=0:enable='not({})'", spoken.join("+")),
        ])
        .args([
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-c:a",
            "aac",
            "-shortest",
        ])
        .arg(dir.join("Film (2020).mkv"))
        .status()
        .is_ok_and(|s| s.success());
    let srt: String = lines
        .iter()
        .enumerate()
        .map(|(i, (a, b))| {
            let time = |t: f64| {
                let ms = ((t - early) * 1000.0).round() as i64;
                format!(
                    "00:{:02}:{:02},{:03}",
                    ms / 60_000,
                    ms / 1000 % 60,
                    ms % 1000
                )
            };
            format!("{}\n{} --> {}\nLine {i}\n\n", i + 1, time(*a), time(*b))
        })
        .collect();
    std::fs::write(dir.join("Film (2020).en.srt"), srt).unwrap();
    made
}

/// A subtitle made for another release, 2.4 s early: synced to the voices, the timing is shared
/// with later sessions; one set by hand stays until synced again; someone else's session can't change it.
#[tokio::test]
async fn a_subtitle_is_synced_to_the_voices_and_its_timing_shared() {
    let media = tempfile::tempdir().unwrap();
    if !film_with_subtitle(media.path(), 2.4) {
        eprintln!("ffmpeg missing: skipped");
        return;
    }
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;
    let library = common::create_library(&app, &token, "movies", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let file: i64 = sqlx::query_scalar("SELECT id FROM media_files")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let play = |token: String| {
        let app = app.clone();
        async move {
            let body = json!({ "capabilities": { "containers": ["mkv", "matroska"], "video_codecs": ["h264"], "audio_codecs": ["aac"] } });
            let session = json(
                call(
                    &app,
                    Method::POST,
                    &format!("/api/v1/files/{file}/playback"),
                    Some(&token),
                    Some(body),
                )
                .await,
            )
            .await;
            session["session_id"].as_str().unwrap().to_owned()
        }
    };
    let session = play(token.clone()).await;
    let track = format!("/api/v1/playback/{session}/subtitles/x0");
    let send = |method: Method, uri: String, token: String, body: Option<Value>| {
        let app = app.clone();
        async move {
            let response = call(&app, method, &uri, Some(&token), body).await;
            let status = response.status();
            (
                status,
                serde_json::from_str::<Value>(&common::text(response).await).unwrap_or(Value::Null),
            )
        }
    };
    let first_cue = |vtt: String| {
        let line = vtt.lines().find(|l| l.contains("-->")).unwrap().to_owned();
        let from = line.split(" --> ").next().unwrap().to_owned();
        let parts: Vec<f64> = from.split(':').map(|p| p.parse().unwrap()).collect();
        parts[0] * 3600.0 + parts[1] * 60.0 + parts[2]
    };
    let served = |session: String| {
        let app = app.clone();
        async move {
            common::text(
                call(
                    &app,
                    Method::GET,
                    &format!("/api/v1/playback/{session}/subtitles/x0.vtt"),
                    None,
                    None,
                )
                .await,
            )
            .await
        }
    };
    // As the file has it: 0.6 s, the first line's 3 s less 2.4.
    assert!((first_cue(served(session.clone()).await) - 0.6).abs() < 0.01);
    assert_eq!(
        send(Method::GET, format!("{track}/timing"), token.clone(), None)
            .await
            .1,
        Value::Null
    );

    let (status, synced) = send(
        Method::POST,
        format!("{track}/sync"),
        token.clone(),
        Some(json!({})),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{synced}");
    assert_eq!(synced["source"], "synced", "{synced}");
    assert!(
        (synced["offset_ms"].as_i64().unwrap() - 2400).abs() <= 100,
        "{synced}"
    );
    // Served on time, in a later session too.
    let later = play(token.clone()).await;
    assert!((first_cue(served(later.clone()).await) - 3.0).abs() <= 0.1);

    // Set by hand: kept by a sync not asked again, replaced by one asked again.
    let (status, hand) = send(
        Method::PUT,
        format!("{track}/timing"),
        token.clone(),
        Some(json!({ "offset_ms": 1000 })),
    )
    .await;
    assert_eq!((status, &hand["source"]), (StatusCode::OK, &json!("hand")));
    assert!((first_cue(served(session.clone()).await) - 1.6).abs() < 0.01);
    assert_eq!(
        send(
            Method::POST,
            format!("{track}/sync"),
            token.clone(),
            Some(json!({}))
        )
        .await
        .1["source"],
        "hand"
    );
    assert_eq!(
        send(
            Method::POST,
            format!("{track}/sync"),
            token.clone(),
            Some(json!({ "again": true }))
        )
        .await
        .1["source"],
        "synced"
    );

    // Someone else can't change it through a session that isn't theirs.
    let (_, other) = common::create_user(&app, &token, "rita", "user").await;
    let (status, _) = send(
        Method::PUT,
        format!("{track}/timing"),
        other,
        Some(json!({ "offset_ms": 0 })),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    // Reset: as the file has it again.
    assert_eq!(
        send(
            Method::DELETE,
            format!("{track}/timing"),
            token.clone(),
            None
        )
        .await
        .0,
        StatusCode::NO_CONTENT
    );
    assert!((first_cue(served(session).await) - 0.6).abs() < 0.01);
}

#[tokio::test]
async fn cached_tracks_of_changed_or_removed_files_are_swept() {
    let f = fixture().await;
    let (size, modified): (i64, i64) =
        sqlx::query_as("SELECT size, modified_at FROM media_files WHERE id = ?")
            .bind(f.file_id)
            .fetch_one(&f.state.db)
            .await
            .unwrap();
    let dir = f.state.data_dir.join("subtitles-cache");
    std::fs::create_dir_all(&dir).unwrap();
    let id = f.file_id;
    let current = dir.join(format!("{id}-{size}-{modified}-2.vtt"));
    let changed = dir.join(format!("{id}-{}-{modified}-2.vtt", size + 1));
    let gone = dir.join(format!(
        "{}-{size}-{modified}-x0123456789abcdef.failed",
        id + 1000
    ));
    let other = dir.join("notes.txt");
    for path in [&current, &changed, &gone, &other] {
        std::fs::write(path, "WEBVTT").unwrap();
    }
    assert_eq!(
        lithium_server::api::sweep_subtitle_cache(&f.state)
            .await
            .unwrap(),
        2
    );
    assert!(current.exists() && other.exists());
    assert!(!changed.exists() && !gone.exists());
}
