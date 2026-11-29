mod common;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::Router;
use axum::extract::{Query, State};
use axum::http::{Method, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use common::{call, create_user, json, setup_owner};
use lithium_server::metadata::ProviderUrls;
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};
use tempfile::TempDir;

// ---- mock providers ----

#[derive(Clone)]
struct Mock {
    base: String,
    /// Request paths with their query strings, in order.
    log: Arc<Mutex<Vec<String>>>,
}

type Q = Query<HashMap<String, String>>;

fn png(width: u32, height: u32) -> Response {
    let mut bytes = Vec::new();
    image::RgbImage::from_pixel(width, height, image::Rgb([200, 30, 30]))
        .write_to(
            &mut std::io::Cursor::new(&mut bytes),
            image::ImageFormat::Png,
        )
        .unwrap();
    ([(header::CONTENT_TYPE, "image/png")], bytes).into_response()
}

async fn tmdb_search(Query(q): Q) -> Response {
    assert_eq!(
        q.get("api_key").map(String::as_str),
        Some("test-key"),
        "TMDB key must be sent"
    );
    let results = match q.get("query").map(String::as_str) {
        Some("The Matrix") => json!([
            { "id": 999, "release_date": "2021-12-22" },
            { "id": 603, "release_date": "1999-03-30" },
        ]),
        _ => json!([]),
    };
    axum::Json(json!({ "results": results })).into_response()
}

async fn tmdb_movie(axum::extract::Path(id): axum::extract::Path<String>) -> Response {
    let body = match id.as_str() {
        "603" => json!({ "id": 603, "title": "The Matrix", "overview": "Neo wakes up.",
            "release_date": "1999-03-30", "genres": [{ "name": "Action" }, { "name": "Science Fiction" }],
            "poster_path": "/matrix.png", "backdrop_path": null, "imdb_id": "tt0133093" }),
        "604" => json!({ "id": 604, "title": "The Matrix Reloaded", "overview": "More Neo.",
            "release_date": "2003-05-15", "genres": [], "poster_path": null, "backdrop_path": null, "imdb_id": null }),
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    axum::Json(body).into_response()
}

async fn tmdb_release_dates(axum::extract::Path(id): axum::extract::Path<String>) -> Response {
    if id != "603" {
        return StatusCode::NOT_FOUND.into_response();
    }
    axum::Json(json!({ "id": 603, "results": [
        { "iso_3166_1": "DE", "release_dates": [{ "certification": "16", "type": 3 }] },
        { "iso_3166_1": "US", "release_dates": [{ "certification": "", "type": 1 }, { "certification": "R", "type": 3 }] },
    ] }))
    .into_response()
}

async fn tmdb_find(axum::extract::Path(id): axum::extract::Path<String>, Query(q): Q) -> Response {
    let found = id == "81189" && q.get("external_source").is_some_and(|s| s == "tvdb_id");
    let tv = if found {
        json!([{ "id": 1396 }])
    } else {
        json!([])
    };
    axum::Json(json!({ "tv_results": tv, "movie_results": [] })).into_response()
}

async fn tmdb_tv_ratings() -> Response {
    axum::Json(json!({ "id": 1396, "results": [
        { "iso_3166_1": "US", "rating": "TV-MA" }, { "iso_3166_1": "FR", "rating": "16" },
    ] }))
    .into_response()
}

async fn tvmaze_search(Query(q): Q) -> Response {
    match q.get("q").map(String::as_str) {
        Some("Breaking Bad") => {
            axum::Json(json!([{ "score": 0.9, "show": { "id": 169, "premiered": "2008-01-20" } }]))
                .into_response()
        }
        Some("Fail Show") => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
        _ => axum::Json(json!([])).into_response(),
    }
}

async fn tvmaze_show(
    State(mock): State<Mock>,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> Response {
    if id != "169" {
        return StatusCode::NOT_FOUND.into_response();
    }
    axum::Json(
        json!({ "id": 169, "name": "Breaking Bad", "premiered": "2008-01-20",
        "summary": "<p>A chemistry teacher <b>cooks</b>.</p>", "genres": ["Drama", "Crime"],
        "image": { "original": format!("{}/img/bb.png", mock.base) },
        "externals": { "thetvdb": 81189, "imdb": "tt0903747" } }),
    )
    .into_response()
}

async fn tvmaze_seasons() -> Response {
    axum::Json(
        json!([{ "number": 1, "summary": null, "premiereDate": "2008-01-20", "image": null }]),
    )
    .into_response()
}

async fn tvmaze_episodes() -> Response {
    axum::Json(json!([
        { "id": 9001, "name": "Pilot", "season": 1, "number": 1, "airdate": "2008-01-20", "summary": "<p>It begins.</p>", "image": null },
        { "id": 9002, "name": "Cat's in the Bag...", "season": 1, "number": 2, "airdate": "2008-01-27", "summary": null, "image": null },
        { "id": 9100, "name": "Minisode", "season": 1, "number": null, "airdate": "2009-02-17", "summary": null, "image": null },
    ]))
    .into_response()
}

async fn mb_artist(Query(q): Q) -> Response {
    let artists = if q.get("query").is_some_and(|s| s == "artist:\"Daft Punk\"") {
        json!([{ "id": "mb-daft", "name": "Daft Punk", "score": 100, "disambiguation": "French duo",
            "life-span": { "begin": "1993" } }])
    } else {
        json!([])
    };
    axum::Json(json!({ "artists": artists })).into_response()
}

async fn mb_release_group(Query(q): Q) -> Response {
    let groups = if q
        .get("query")
        .is_some_and(|s| s.contains("\"Discovery\"") && s.contains("arid:\"mb-daft\""))
    {
        json!([{ "id": "rg-disc", "title": "Discovery", "score": 100, "first-release-date": "2001-03-12" }])
    } else {
        json!([])
    };
    axum::Json(json!({ "release-groups": groups })).into_response()
}

async fn log_requests(
    State(mock): State<Mock>,
    uri: Uri,
    request: axum::extract::Request,
    next: axum::middleware::Next,
) -> Response {
    mock.log.lock().unwrap().push(uri.to_string());
    next.run(request).await
}

async fn start_mock() -> (ProviderUrls, Mock) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let mock = Mock {
        base: base.clone(),
        log: Arc::default(),
    };
    let app = Router::new()
        .route("/tmdb/search/movie", get(tmdb_search))
        .route("/tmdb/movie/{id}", get(tmdb_movie))
        .route("/tmdb/movie/{id}/release_dates", get(tmdb_release_dates))
        .route("/tmdb/find/{id}", get(tmdb_find))
        .route("/tmdb/tv/1396/content_ratings", get(tmdb_tv_ratings))
        .route("/tmdbimg/matrix.png", get(|| async { png(1000, 1500) }))
        .route("/tvmaze/search/shows", get(tvmaze_search))
        .route("/tvmaze/shows/{id}", get(tvmaze_show))
        .route("/tvmaze/shows/{id}/seasons", get(tvmaze_seasons))
        .route("/tvmaze/shows/{id}/episodes", get(tvmaze_episodes))
        .route("/img/bb.png", get(|| async { png(680, 1000) }))
        .route("/mb/artist", get(mb_artist))
        .route("/mb/release-group", get(mb_release_group))
        .route(
            "/caa/release-group/rg-disc/front-500",
            get(|| async { png(500, 500) }),
        )
        .layer(axum::middleware::from_fn_with_state(
            mock.clone(),
            log_requests,
        ))
        .with_state(mock.clone());
    tokio::spawn(axum::serve(listener, app).into_future());
    let urls = ProviderUrls {
        tmdb_api: format!("{base}/tmdb"),
        tmdb_images: format!("{base}/tmdbimg"),
        tvmaze_api: format!("{base}/tvmaze"),
        musicbrainz_api: format!("{base}/mb"),
        cover_art: format!("{base}/caa"),
    };
    (urls, mock)
}

// ---- fixture ----

struct Fixture {
    state: AppState,
    app: Router,
    token: String,
    mock: Mock,
    data: TempDir,
}

async fn fixture() -> Fixture {
    let (urls, mock) = start_mock().await;
    let data = tempfile::tempdir().unwrap();
    let state = AppState::open_with(data.path(), urls).await.unwrap();
    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;
    Fixture {
        state,
        app,
        token,
        mock,
        data,
    }
}

impl Fixture {
    async fn library(&self, kind: &str, files: &[&str]) -> (i64, TempDir) {
        let media = tempfile::tempdir().unwrap();
        for file in files {
            let path = media.path().join(file);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, "").unwrap();
        }
        let body = json!({ "name": kind, "kind": kind, "folders": [media.path()] });
        let response = call(
            &self.app,
            Method::POST,
            "/api/v1/libraries",
            Some(&self.token),
            Some(body),
        )
        .await;
        let id = json(response).await["id"].as_i64().unwrap();
        self.settle(id).await;
        (id, media)
    }

    async fn settle(&self, library: i64) {
        self.state.scanner.wait_idle(library).await;
        self.state.metadata.wait_idle().await;
    }

    async fn get(&self, uri: &str) -> Value {
        json(call(&self.app, Method::GET, uri, Some(&self.token), None).await).await
    }

    async fn top(&self, library: i64) -> Vec<Value> {
        self.get(&format!("/api/v1/libraries/{library}/items"))
            .await["items"]
            .as_array()
            .unwrap()
            .clone()
    }

    async fn children(&self, id: &Value) -> Vec<Value> {
        self.get(&format!("/api/v1/items/{id}/children"))
            .await
            .as_array()
            .unwrap()
            .clone()
    }

    fn requests(&self, prefix: &str) -> usize {
        self.mock
            .log
            .lock()
            .unwrap()
            .iter()
            .filter(|r| r.starts_with(prefix))
            .count()
    }

    async fn set_tmdb_key(&self, key: &str) -> Value {
        let body = json!({ "tmdb_api_key": key });
        json(
            call(
                &self.app,
                Method::PUT,
                "/api/v1/settings/metadata",
                Some(&self.token),
                Some(body),
            )
            .await,
        )
        .await
    }
}

// ---- tests ----

#[tokio::test]
async fn shows_and_episodes_match_without_any_key() {
    let f = fixture().await;
    let (id, _media) = f
        .library(
            "shows",
            &[
                "Breaking Bad/Season 1/Breaking Bad - S01E01.mkv",
                "Breaking Bad/Season 1/Breaking Bad - S01E02.mkv",
            ],
        )
        .await;

    let show = &f.top(id).await[0];
    assert_eq!(show["metadata_status"], "matched");
    assert_eq!(show["title"], "Breaking Bad");
    assert_eq!(show["overview"], "A chemistry teacher cooks.");
    assert_eq!(show["genres"], json!(["Drama", "Crime"]));
    assert_eq!(
        show["external_ids"],
        json!({ "tvmaze": "169", "thetvdb": "81189", "imdb": "tt0903747" })
    );
    assert_eq!(show["year"], 2008);
    assert!(
        show["poster_url"]
            .as_str()
            .unwrap()
            .starts_with(&format!("/api/v1/items/{}/images/poster", show["id"]))
    );

    let seasons = f.children(&show["id"]).await;
    assert_eq!(seasons[0]["title"], "Season 1");
    assert_eq!(seasons[0]["metadata_status"], "matched");
    let episodes = f.children(&seasons[0]["id"]).await;
    assert_eq!(episodes[0]["title"], "Pilot");
    assert_eq!(episodes[0]["air_date"], "2008-01-20");
    assert_eq!(episodes[0]["overview"], "It begins.");
    assert_eq!(episodes[1]["title"], "Cat's in the Bag...");
}

#[tokio::test]
async fn movies_wait_for_a_tmdb_key() {
    let f = fixture().await;
    let (id, _media) = f.library("movies", &["The Matrix (1999).mkv"]).await;
    assert_eq!(f.top(id).await[0]["metadata_status"], "pending");
    assert_eq!(f.requests("/tmdb"), 0);

    let settings = f.set_tmdb_key("test-key").await;
    assert_eq!(
        settings,
        json!({ "tmdb_api_key_set": true, "language": "en-US" })
    );
    f.state.metadata.wait_idle().await;

    let movie = &f.top(id).await[0];
    assert_eq!(movie["metadata_status"], "matched", "{movie}");
    assert_eq!(
        movie["external_ids"],
        json!({ "tmdb": "603", "imdb": "tt0133093" }),
        "same-year result preferred"
    );
    assert_eq!(movie["overview"], "Neo wakes up.");
    assert_eq!(movie["genres"], json!(["Action", "Science Fiction"]));
    assert_eq!(movie["air_date"], "1999-03-30");
    assert!(movie["poster_url"].is_string());
    assert!(movie["backdrop_url"].is_null());
    // The mock poster is solid red: background is a dark red, accent a readable red.
    let colors = &movie["colors"];
    assert!(colors["background"].as_str().unwrap().starts_with('#'));
    assert_eq!(colors["text"].as_str().unwrap().len(), 7);
}

#[tokio::test]
async fn provider_errors_fail_and_unknown_titles_are_unmatched() {
    let f = fixture().await;
    let (id, _media) = f
        .library(
            "shows",
            &[
                "Fail Show/Season 1/Fail Show S01E01.mkv",
                "Nothing Known/Nothing Known S01E01.mkv",
            ],
        )
        .await;
    let shows = f.top(id).await;
    let status: HashMap<&str, &str> = shows
        .iter()
        .map(|s| {
            (
                s["title"].as_str().unwrap(),
                s["metadata_status"].as_str().unwrap(),
            )
        })
        .collect();
    assert_eq!(status["Fail Show"], "failed");
    assert_eq!(status["Nothing Known"], "unmatched");

    // Failed items are not retried immediately.
    let before = f.requests("/tvmaze");
    f.state.metadata.request();
    f.state.metadata.wait_idle().await;
    assert_eq!(f.requests("/tvmaze"), before);
}

#[tokio::test]
async fn music_matches_artist_and_album_cover() {
    let f = fixture().await;
    let (id, _media) = f
        .library("music", &["Daft Punk/Discovery/01 - One More Time.mp3"])
        .await;
    let artist = &f.top(id).await[0];
    assert_eq!(artist["metadata_status"], "matched");
    assert_eq!(artist["overview"], "French duo");
    assert_eq!(artist["external_ids"], json!({ "musicbrainz": "mb-daft" }));

    let album = &f.children(&artist["id"]).await[0];
    assert_eq!(album["metadata_status"], "matched");
    assert_eq!(album["year"], 2001);
    assert!(album["poster_url"].is_string());
    let track = &f.children(&album["id"]).await[0];
    assert_eq!(track["metadata_status"], "none");

    let log = f.mock.log.lock().unwrap().clone();
    assert!(
        log.iter().all(|r| !r.contains("owner")),
        "no user data in provider requests"
    );
}

#[tokio::test]
async fn images_are_resized_and_cached() {
    let f = fixture().await;
    let (id, _media) = f
        .library("shows", &["Breaking Bad/Breaking Bad S01E01.mkv"])
        .await;
    let show = &f.top(id).await[0];
    let url = show["poster_url"].as_str().unwrap();

    let original = call(&f.app, Method::GET, url, Some(&f.token), None).await;
    assert_eq!(original.status(), StatusCode::OK);
    assert_eq!(original.headers()[header::CONTENT_TYPE], "image/png");
    assert!(
        original.headers()[header::CACHE_CONTROL]
            .to_str()
            .unwrap()
            .contains("max-age")
    );

    let small_uri = format!("{url}&width=300");
    let small = call(&f.app, Method::GET, &small_uri, Some(&f.token), None).await;
    assert_eq!(small.headers()[header::CONTENT_TYPE], "image/jpeg");
    let bytes = common::text_bytes(small).await;
    assert_eq!(image::load_from_memory(&bytes).unwrap().width(), 320);
    let cached = f
        .data
        .path()
        .join(format!("images/{}/poster_w320.jpg", show["id"]));
    assert!(cached.exists());
    let again = call(&f.app, Method::GET, &small_uri, Some(&f.token), None).await;
    assert_eq!(common::text_bytes(again).await, bytes);

    let missing = format!("/api/v1/items/{}/images/backdrop", show["id"]);
    assert_eq!(
        call(&f.app, Method::GET, &missing, Some(&f.token), None)
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
    let (_, kid) = create_user(&f.app, &f.token, "kid", "user").await;
    assert_eq!(
        call(&f.app, Method::GET, url, Some(&kid), None)
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn manual_match_and_refresh() {
    let f = fixture().await;
    f.set_tmdb_key("test-key").await;
    let (id, _media) = f.library("movies", &["Matrix 2 (2003).mkv"]).await;
    let movie = &f.top(id).await[0];
    assert_eq!(movie["metadata_status"], "unmatched");
    let uri = format!("/api/v1/items/{}/metadata/match", movie["id"]);

    let response = call(
        &f.app,
        Method::PUT,
        &uri,
        Some(&f.token),
        Some(json!({ "provider_id": "604" })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let matched = json(response).await;
    assert_eq!(matched["title"], "The Matrix Reloaded");
    assert_eq!(matched["metadata_status"], "matched");
    assert!(matched["files"].is_array());

    let unknown = call(
        &f.app,
        Method::PUT,
        &uri,
        Some(&f.token),
        Some(json!({ "provider_id": "1" })),
    )
    .await;
    assert_eq!(unknown.status(), StatusCode::BAD_REQUEST);

    let (_, kid) = create_user(&f.app, &f.token, "kid", "user").await;
    let forbidden = call(
        &f.app,
        Method::PUT,
        &uri,
        Some(&kid),
        Some(json!({ "provider_id": "604" })),
    )
    .await;
    assert_eq!(forbidden.status(), StatusCode::FORBIDDEN);

    let before = f.requests("/tmdb/search");
    let refresh = format!("/api/v1/items/{}/metadata/refresh", movie["id"]);
    let response = call(&f.app, Method::POST, &refresh, Some(&f.token), None).await;
    assert_eq!(response.status(), StatusCode::ACCEPTED);
    f.state.metadata.wait_idle().await;
    assert!(
        f.requests("/tmdb/search") > before,
        "refresh searches again"
    );
}

#[tokio::test]
async fn metadata_settings_are_admin_only_and_key_is_write_only() {
    let f = fixture().await;
    let settings = f.get("/api/v1/settings/metadata").await;
    assert_eq!(
        settings,
        json!({ "tmdb_api_key_set": false, "language": "en-US" })
    );

    let body = json!({ "tmdb_api_key": "secret-value", "language": "fr-FR" });
    let response = call(
        &f.app,
        Method::PUT,
        "/api/v1/settings/metadata",
        Some(&f.token),
        Some(body),
    )
    .await;
    let text = common::text(response).await;
    assert!(!text.contains("secret-value"));
    assert_eq!(
        f.get("/api/v1/settings/metadata").await,
        json!({ "tmdb_api_key_set": true, "language": "fr-FR" })
    );

    let bad = json!({ "language": "french" });
    let response = call(
        &f.app,
        Method::PUT,
        "/api/v1/settings/metadata",
        Some(&f.token),
        Some(bad),
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);

    assert_eq!(f.set_tmdb_key("").await["tmdb_api_key_set"], false);

    let (_, kid) = create_user(&f.app, &f.token, "kid", "user").await;
    let response = call(
        &f.app,
        Method::GET,
        "/api/v1/settings/metadata",
        Some(&kid),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn ratings_come_from_tmdb_and_manual_ones_stick() {
    let f = fixture().await;
    let (movies, _m) = f.library("movies", &["The Matrix (1999).mkv"]).await;
    let (shows, _s) = f
        .library(
            "shows",
            &["Breaking Bad/Season 1/Breaking Bad - S01E01.mkv"],
        )
        .await;
    // Without a key, shows are matched but not rated.
    let show = &f.top(shows).await[0];
    assert_eq!(show["metadata_status"], "matched");
    assert!(show["content_rating"].is_null());

    f.set_tmdb_key("test-key").await;
    f.state.metadata.wait_idle().await;
    let movie = &f.top(movies).await[0];
    assert_eq!(
        (movie["content_rating"].as_str(), movie["min_age"].as_i64()),
        (Some("R"), Some(17)),
        "US preferred for en-US"
    );
    assert_eq!(movie["rating_source"], "provider");
    let show = &f.top(shows).await[0];
    assert_eq!(
        (show["content_rating"].as_str(), show["min_age"].as_i64()),
        (Some("TV-MA"), Some(17))
    );

    // A manual rating survives a refresh.
    let uri = format!("/api/v1/items/{}/rating", movie["id"]);
    let body = json!({ "content_rating": "PG" });
    let rated = json(call(&f.app, Method::PUT, &uri, Some(&f.token), Some(body)).await).await;
    assert_eq!(
        (
            rated["content_rating"].as_str(),
            rated["min_age"].as_i64(),
            rated["rating_source"].as_str()
        ),
        (Some("PG"), Some(8), Some("manual"))
    );
    let refresh = format!("/api/v1/items/{}/metadata/refresh", movie["id"]);
    call(&f.app, Method::POST, &refresh, Some(&f.token), None).await;
    f.state.metadata.wait_idle().await;
    assert_eq!(f.top(movies).await[0]["content_rating"], "PG");

    // Resetting fetches the provider's again.
    let reset = json(call(&f.app, Method::DELETE, &uri, Some(&f.token), None).await).await;
    assert!(reset["rating_source"].is_null());
    f.state.metadata.wait_idle().await;
    assert_eq!(f.top(movies).await[0]["content_rating"], "R");

    for bad in [
        json!({ "content_rating": "Weird" }),
        json!({ "content_rating": "PG", "min_age": 40 }),
    ] {
        let response = call(&f.app, Method::PUT, &uri, Some(&f.token), Some(bad)).await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    }
}

#[tokio::test]
async fn pending_metadata_resumes_without_file_changes() {
    let f = fixture().await;
    let (id, _media) = f.library("movies", &["The Matrix (1999).mkv"]).await;
    assert_eq!(f.top(id).await[0]["metadata_status"], "pending");
    // A key that arrived without a metadata run (as after a restart mid-run).
    lithium_server::metadata::set_setting(&f.state.db, "tmdb_api_key", Some("test-key"))
        .await
        .unwrap();
    let uri = format!("/api/v1/libraries/{id}/scan");
    call(&f.app, Method::POST, &uri, Some(&f.token), None).await;
    f.settle(id).await;
    assert_eq!(f.top(id).await[0]["metadata_status"], "matched");
}
