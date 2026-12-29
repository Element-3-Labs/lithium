use crate::common;

use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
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

/// Slow cover downloads in flight now, and at most (only one test asks for slow covers).
static SLOW_COVERS: AtomicUsize = AtomicUsize::new(0);
static MOST_SLOW_COVERS: AtomicUsize = AtomicUsize::new(0);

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
        Some("Matrix Reloaded") => json!([{ "id": 604, "release_date": "2003-05-15" }]),
        // A folder named after a remaster: the year finds an obscure namesake, the title alone
        // finds the famous film first.
        Some("SEVEN") if q.contains_key("year") => json!([
            { "id": 2020, "title": "Seven", "release_date": "2020-03-01", "popularity": 1.5 },
        ]),
        Some("SEVEN") => json!([
            { "id": 807, "title": "Se7en", "release_date": "1995-09-22", "popularity": 60.0 },
            { "id": 2020, "title": "Seven", "release_date": "2020-03-01", "popularity": 1.5 },
        ]),
        _ => json!([]),
    };
    axum::Json(json!({ "results": results })).into_response()
}

async fn tmdb_movie(axum::extract::Path(id): axum::extract::Path<String>, Query(q): Q) -> Response {
    let details = q
        .get("append_to_response")
        .is_some_and(|a| a.starts_with("credits,release_dates"));
    // A French translation of The Matrix only; Reloaded has none (TMDB then sends no summary).
    if q.get("language").is_some_and(|l| l == "fr-FR") && !details {
        return match id.as_str() {
            "603" => axum::Json(json!({ "id": 603, "title": "Matrix", "overview": "Neo se réveille.", "tagline": "Bienvenue dans le monde réel." })),
            "604" => axum::Json(json!({ "id": 604, "title": "The Matrix Reloaded", "overview": "" })),
            _ => return StatusCode::NOT_FOUND.into_response(),
        }
        .into_response();
    }
    let keanu = json!({ "id": 6384, "name": "Keanu Reeves", "character": "Neo", "profile_path": "/keanu.jpg", "order": 0 });
    let mut body = match id.as_str() {
        "603" => json!({ "id": 603, "title": "The Matrix", "overview": "Neo wakes up.",
            "release_date": "1999-03-30", "genres": [{ "name": "Action" }, { "name": "Science Fiction" }],
            "poster_path": "/matrix.png", "backdrop_path": null, "imdb_id": "tt0133093" }),
        "604" => json!({ "id": 604, "title": "The Matrix Reloaded", "overview": "More Neo.",
            "release_date": "2003-05-15", "genres": [], "poster_path": null, "backdrop_path": null, "imdb_id": null }),
        "807" => {
            json!({ "id": 807, "title": "Se7en", "overview": "Two detectives.", "runtime": 127,
            "release_date": "1995-09-22", "genres": [], "poster_path": null, "backdrop_path": null, "imdb_id": "tt0114369" })
        }
        "2020" => json!({ "id": 2020, "title": "Seven", "overview": "Someone else.", "runtime": 92,
            "release_date": "2020-03-01", "genres": [], "poster_path": null, "backdrop_path": null, "imdb_id": null }),
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    if details && (id == "603" || id == "604") {
        body["belongs_to_collection"] = json!({ "id": 2344, "name": "The Matrix Collection" });
    }
    if details && id == "603" {
        body["runtime"] = json!(136);
        body["tagline"] = json!("Welcome to the Real World.");
        // The official trailer is picked over a fan one and a clip.
        body["videos"] = json!({ "results": [
            { "site": "YouTube", "type": "Trailer", "key": "fan", "official": false },
            { "site": "YouTube", "type": "Clip", "key": "clip", "official": true },
            { "site": "YouTube", "type": "Trailer", "key": "m4tr1x", "official": true },
        ] });
        body["vote_average"] = json!(8.217);
        body["vote_count"] = json!(26000);
        body["production_companies"] = json!([{ "name": "Warner Bros. Pictures" }]);
        body["credits"] = json!({
            "cast": [keanu, { "id": 2975, "name": "Laurence Fishburne", "character": "Morpheus", "profile_path": null }],
            "crew": [
                { "id": 9339, "name": "Lilly Wachowski", "job": "Director", "department": "Directing", "profile_path": null },
                { "id": 9339, "name": "Lilly Wachowski", "job": "Writer", "department": "Writing", "profile_path": null },
                { "id": 1, "name": "Someone", "job": "Editor", "department": "Editing" },
            ],
        });
        body["release_dates"] = json!({ "results": [
            { "iso_3166_1": "DE", "release_dates": [{ "certification": "16", "type": 3 }] },
            { "iso_3166_1": "US", "release_dates": [{ "certification": "", "type": 1 }, { "certification": "R", "type": 3 }] },
        ] });
    } else if details {
        body["credits"] = json!({ "cast": [keanu], "crew": [] });
    }
    axum::Json(body).into_response()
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

async fn tmdb_tv(axum::extract::Path(id): axum::extract::Path<String>) -> Response {
    if id != "1396" {
        return StatusCode::NOT_FOUND.into_response();
    }
    axum::Json(json!({ "id": 1396, "vote_average": 8.9, "vote_count": 15000, "episode_run_time": [47],
        "networks": [{ "name": "AMC" }],
        "created_by": [{ "id": 66633, "name": "Vince Gilligan", "profile_path": "/vince.jpg" }],
        "aggregate_credits": { "cast": [
            { "id": 17419, "name": "Bryan Cranston", "profile_path": "/bryan.jpg", "roles": [{ "character": "Walter White" }] },
        ] },
        "content_ratings": { "results": [
            { "iso_3166_1": "US", "rating": "TV-MA" }, { "iso_3166_1": "FR", "rating": "16" },
        ] } }))
    .into_response()
}

async fn tvdb_login(axum::Json(body): axum::Json<Value>) -> Response {
    if body["apikey"] != "tvdb-key" {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    axum::Json(json!({ "data": { "token": "tvdb-token" } })).into_response()
}

async fn tvdb_series(headers: axum::http::HeaderMap) -> Response {
    if headers.get("authorization").and_then(|v| v.to_str().ok()) != Some("Bearer tvdb-token") {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    axum::Json(json!({ "data": { "averageRuntime": 47, "contentRatings": [{ "name": "TV-14", "country": "usa" }],
        "characters": [
            { "name": "Walter White", "peopleId": 501, "personName": "Bryan Cranston", "personImgURL": "https://tvdb/bryan.jpg", "peopleType": "Actor", "sort": 1 },
            { "name": "Jesse", "peopleId": 502, "personName": "Aaron Paul", "personImgURL": "", "peopleType": "Actor", "sort": 2 },
            { "name": null, "peopleId": 503, "personName": "A Producer", "peopleType": "Producer", "sort": 3 },
        ] } }))
    .into_response()
}

async fn omdb(Query(q): Q) -> Response {
    if q.get("apikey").is_some_and(|k| k == "typo") {
        return (
            StatusCode::UNAUTHORIZED,
            axum::Json(json!({ "Response": "False", "Error": "Invalid API key!" })),
        )
            .into_response();
    }
    if q.get("apikey").is_some_and(|k| k == "limited") {
        return (
            StatusCode::UNAUTHORIZED,
            axum::Json(json!({ "Response": "False", "Error": "Request limit reached!" })),
        )
            .into_response();
    }
    match q.get("i").map(String::as_str) {
        Some("tt0133093") => axum::Json(json!({ "Response": "True", "imdbRating": "8.7", "imdbVotes": "2,100,000",
            "Ratings": [{ "Source": "Internet Movie Database", "Value": "8.7/10" },
                        { "Source": "Rotten Tomatoes", "Value": "83%" }, { "Source": "Metacritic", "Value": "73/100" }] }))
        .into_response(),
        _ => axum::Json(json!({ "Response": "False", "Error": "Incorrect IMDb ID." })).into_response(),
    }
}

async fn tvmaze_lookup(Query(q): Q) -> Response {
    if q.get("thetvdb").is_some_and(|id| id == "81189")
        || q.get("imdb").is_some_and(|id| id == "tt0903747")
    {
        axum::Json(json!({ "id": 169, "premiered": "2008-01-20" })).into_response()
    } else {
        StatusCode::NOT_FOUND.into_response()
    }
}

async fn tvmaze_search(Query(q): Q) -> Response {
    match q.get("q").map(String::as_str) {
        Some("Breaking Bad") => {
            axum::Json(json!([{ "score": 0.9, "show": { "id": 169, "name": "Breaking Bad", "premiered": "2008-01-20", "weight": 99 } }]))
                .into_response()
        }
        Some("Fail Show") => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
        _ => axum::Json(json!([])).into_response(),
    }
}

async fn tvmaze_show(
    State(mock): State<Mock>,
    axum::extract::Path(id): axum::extract::Path<String>,
    Query(q): Q,
) -> Response {
    if id != "169" {
        return StatusCode::NOT_FOUND.into_response();
    }
    let mut show = json!({ "id": 169, "name": "Breaking Bad", "premiered": "2008-01-20",
        "summary": "<p>A chemistry teacher <b>cooks</b>.</p>", "genres": ["Drama", "Crime"],
        "image": { "original": format!("{}/img/bb.png", mock.base) },
        "externals": { "thetvdb": 81189, "imdb": "tt0903747" },
        "rating": { "average": 9.2 }, "network": { "name": "AMC" }, "averageRuntime": 48 });
    if q.get("embed").is_some_and(|e| e == "cast") {
        show["_embedded"] = json!({ "cast": [
            { "person": { "id": 14245, "name": "Bryan Cranston", "image": { "original": format!("{}/img/bryan.png", mock.base) } },
              "character": { "name": "Walter White" } },
            { "person": { "id": 14246, "name": "Aaron Paul", "image": null }, "character": { "name": "Jesse Pinkman" } },
        ] });
    }
    axum::Json(show).into_response()
}

async fn tvmaze_seasons() -> Response {
    axum::Json(
        json!([{ "number": 1, "summary": null, "premiereDate": "2008-01-20", "image": null }]),
    )
    .into_response()
}

async fn tvmaze_episodes(State(mock): State<Mock>) -> Response {
    axum::Json(json!([
        { "id": 9001, "name": "Pilot", "season": 1, "number": 1, "airdate": "2008-01-20", "summary": "<p>It begins.</p>",
          "image": { "original": format!("{}/img/still.png", mock.base) } },
        { "id": 9002, "name": "Cat's in the Bag...", "season": 1, "number": 2, "airdate": "2008-01-27", "summary": null, "image": null },
        { "id": 9100, "name": "Minisode", "season": 1, "number": null, "airdate": "2009-02-17", "summary": null, "image": null },
    ]))
    .into_response()
}

async fn mb_artist(State(mock): State<Mock>, Query(q): Q) -> Response {
    // MusicBrainz sheds load with 503s: the first two searches are turned away.
    let calls = mock
        .log
        .lock()
        .unwrap()
        .iter()
        .filter(|r| r.starts_with("/mb/artist?"))
        .count();
    if calls <= 2 {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            [(header::RETRY_AFTER, "0")],
        )
            .into_response();
    }
    let artists = if q.get("query").is_some_and(|s| s == "artist:\"Daft Punk\"") {
        json!([{ "id": "mb-daft", "name": "Daft Punk", "score": 100, "disambiguation": "French duo",
            "life-span": { "begin": "1993" } }])
    } else if q.get("query").is_some_and(|s| s == "artist:\"Pink\"") {
        // A search hit on a word of the name, not the artist tagged.
        json!([{ "id": "mb-floyd", "name": "Pink Floyd", "sort-name": "Pink Floyd", "score": 100 }])
    } else {
        json!([])
    };
    axum::Json(json!({ "artists": artists })).into_response()
}

/// A release group by id: what an `album.nfo` points to.
async fn mb_release_group_by_id(axum::extract::Path(id): axum::extract::Path<String>) -> Response {
    if id != "rg-disc" {
        return StatusCode::NOT_FOUND.into_response();
    }
    // No curated genre: the most voted tags stand in (a tag without votes doesn't).
    axum::Json(json!({ "id": "rg-disc", "title": "Discovery", "first-release-date": "2001-03-12", "genres": [],
        "tags": [{ "name": "house", "count": 3 }, { "name": "electronic", "count": 5 }, { "name": "seen live", "count": 0 }] }))
        .into_response()
}

async fn mb_artist_by_id(axum::extract::Path(id): axum::extract::Path<String>) -> Response {
    if id != "mb-daft" {
        return StatusCode::NOT_FOUND.into_response();
    }
    axum::Json(json!({ "id": "mb-daft", "name": "Daft Punk", "genres": [{ "name": "french house" }, { "name": "electronic" }] }))
        .into_response()
}

async fn mb_release_group(Query(q): Q) -> Response {
    let query = q.get("query").map(String::as_str).unwrap_or_default();
    let groups = if q.get("artist").is_some_and(|a| a == "mb-daft") {
        // Browse: the artist's albums and EPs (a compilation is missing).
        json!([
            { "id": "rg-disc", "title": "Discovery", "first-release-date": "2001-03-12" },
            { "id": "rg-home", "title": "Homework", "first-release-date": "1997-01-20" },
        ])
    } else if query.contains("\"Discovery\"") && query.contains("arid:\"mb-daft\"") {
        json!([{ "id": "rg-disc", "title": "Discovery", "score": 100, "first-release-date": "2001-03-12" }])
    } else if query.contains("\"Musique Vol. 1\"") && query.contains("arid:\"mb-daft\"") {
        json!([{ "id": "rg-musique", "title": "Musique Vol. 1", "score": 100, "first-release-date": "2006-04-04" }])
    } else {
        json!([])
    };
    axum::Json(json!({ "release-groups": groups })).into_response()
}

/// A model on Anthropic's API that knows one file: "Neo.Wakes…" is The Matrix.
async fn ai_messages(axum::Json(body): axum::Json<Value>) -> Response {
    let facts: Value =
        serde_json::from_str(body["messages"][0]["content"].as_str().unwrap()).unwrap();
    let path = facts["path"].as_str().unwrap();
    assert!(
        !path.contains("/tmp") && path.split('/').count() <= 3,
        "only the end of the path: {path}"
    );
    let answer = if path.contains("Neo.Wakes") {
        json!({ "title": "The Matrix", "year": 1999, "confidence": 90 })
    } else {
        json!({ "title": "", "year": null, "confidence": 0 })
    };
    axum::Json(json!({ "stop_reason": "end_turn", "content": [{ "type": "text", "text": answer.to_string() }] }))
        .into_response()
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
        .route("/tmdb/find/{id}", get(tmdb_find))
        .route("/tmdb/tv/{id}", get(tmdb_tv))
        .route("/tvdb/login", axum::routing::post(tvdb_login))
        .route("/tvdb/series/{id}/extended", get(tvdb_series))
        .route("/omdb/", get(omdb))
        .route("/tmdbimg/matrix.png", get(|| async { png(1000, 1500) }))
        .route("/tmdbimg/keanu.jpg", get(|| async { png(342, 513) }))
        .route("/tvmaze/search/shows", get(tvmaze_search))
        .route("/tvmaze/lookup/shows", get(tvmaze_lookup))
        .route("/tvmaze/shows/{id}", get(tvmaze_show))
        .route("/tvmaze/shows/{id}/seasons", get(tvmaze_seasons))
        .route("/tvmaze/shows/{id}/episodes", get(tvmaze_episodes))
        .route("/img/bb.png", get(|| async { png(680, 1000) }))
        .route("/img/still.png", get(|| async { png(640, 360) }))
        .route("/ai/v1/messages", axum::routing::post(ai_messages))
        .route("/mb/artist", get(mb_artist))
        .route("/mb/artist/{id}", get(mb_artist_by_id))
        .route("/mb/release-group", get(mb_release_group))
        .route("/mb/release-group/{id}", get(mb_release_group_by_id))
        .route(
            "/caa/release-group/rg-disc/front-500",
            get(|| async { png(500, 500) }),
        )
        // Slow covers, to see whether matching overlaps them.
        .route(
            "/caa/release-group/{id}/front-500",
            get(|| async {
                let now = SLOW_COVERS.fetch_add(1, Ordering::SeqCst) + 1;
                MOST_SLOW_COVERS.fetch_max(now, Ordering::SeqCst);
                tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
                SLOW_COVERS.fetch_sub(1, Ordering::SeqCst);
                png(500, 500)
            }),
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
        tvdb_api: format!("{base}/tvdb"),
        omdb_api: format!("{base}/omdb"),
        opensubtitles_api: "http://127.0.0.1:9".into(),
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
    (urls, mock)
}

// ---- fixture ----

pub struct Fixture {
    pub state: AppState,
    pub app: Router,
    pub token: String,
    mock: Mock,
    data: TempDir,
}

pub async fn fixture() -> Fixture {
    let _ = tracing_subscriber::fmt()
        .with_test_writer()
        .with_env_filter("lithium_server=debug")
        .try_init();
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
    pub async fn library(&self, kind: &str, files: &[&str]) -> (i64, TempDir) {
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

    pub async fn settle(&self, library: i64) {
        self.state.scanner.wait_idle(library).await;
        self.state.metadata.wait_idle().await;
    }

    pub async fn get(&self, uri: &str) -> Value {
        json(call(&self.app, Method::GET, uri, Some(&self.token), None).await).await
    }

    pub async fn top(&self, library: i64) -> Vec<Value> {
        self.get(&format!("/api/v1/libraries/{library}/items"))
            .await["items"]
            .as_array()
            .unwrap()
            .clone()
    }

    pub async fn children(&self, id: &Value) -> Vec<Value> {
        self.get(&format!("/api/v1/items/{id}/children"))
            .await
            .as_array()
            .unwrap()
            .clone()
    }

    pub fn requests(&self, prefix: &str) -> usize {
        self.mock
            .log
            .lock()
            .unwrap()
            .iter()
            .filter(|r| r.starts_with(prefix))
            .count()
    }

    pub async fn set_tmdb_key(&self, key: &str) -> Value {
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

    // Episodes take no provider image: their picture is a frame of their file, their colours
    // their season's (here none, so the show's).
    assert_eq!(f.requests("/img/still.png"), 0);
    assert!(episodes[0]["colors"].is_object());
    assert_eq!(episodes[0]["colors"], show["colors"]);
    let url = episodes[0]["poster_url"].as_str().unwrap();
    // The file is empty: no frame, and no backdrop on the show to fall back to.
    let response = call(&f.app, Method::GET, url, Some(&f.token), None).await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
    let dir = f
        .data
        .path()
        .join("images")
        .join(episodes[0]["id"].to_string());
    let failed = std::fs::read_dir(&dir).unwrap().any(|e| {
        e.unwrap()
            .file_name()
            .to_string_lossy()
            .ends_with(".failed")
    });
    assert!(failed, "the failure is remembered");
}

/// 25 s of 320x240 video. `false` without ffmpeg.
fn sample_video(path: &std::path::Path) -> bool {
    let status = std::process::Command::new("ffmpeg")
        .args(["-v", "error", "-y", "-f", "lavfi", "-i"])
        .arg("testsrc=duration=25:size=320x240:rate=24")
        .args([
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-pix_fmt",
            "yuv420p",
        ])
        .arg(path)
        .status();
    match status {
        Ok(s) => {
            assert!(s.success());
            true
        }
        Err(_) => {
            eprintln!("ffmpeg not found; skipping");
            false
        }
    }
}

#[tokio::test]
async fn an_episode_picture_is_a_frame_of_its_video() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    let path = media
        .path()
        .join("Breaking Bad/Season 1/Breaking Bad - S01E01.mkv");
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    if !sample_video(&path) {
        return;
    }
    let body = json!({ "name": "Shows", "kind": "shows", "folders": [media.path()] });
    let id = json(
        call(
            &f.app,
            Method::POST,
            "/api/v1/libraries",
            Some(&f.token),
            Some(body),
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();
    f.settle(id).await;
    let show = &f.top(id).await[0];
    let season = &f.children(&show["id"]).await[0];
    let episode = &f.children(&season["id"]).await[0];
    let url = format!("{}&width=160", episode["poster_url"].as_str().unwrap());

    let response = call(&f.app, Method::GET, &url, Some(&f.token), None).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()[header::CONTENT_TYPE], "image/jpeg");
    let bytes = common::text_bytes(response).await;
    let frame = image::load_from_memory(&bytes).unwrap();
    assert_eq!((frame.width(), frame.height()), (160, 120));
    // Made once, then served from the cache.
    let dir = f.data.path().join("images").join(episode["id"].to_string());
    assert!(std::fs::read_dir(&dir).unwrap().any(|e| {
        let name = e.unwrap().file_name().to_string_lossy().into_owned();
        name.starts_with("frame-") && name.ends_with(".jpg")
    }));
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
        json!({ "tmdb_api_key_set": true, "language": "en-US", "tvdb_api_key_set": false, "tvdb_pin_set": false, "trakt_set": false, "simkl_set": false,
            "lastfm_api_key_set": false, "omdb_api_key_set": false, "omdb_total": 0, "omdb_scored": 0, "omdb_paused_until": null })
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
async fn music_without_any_picture_gets_a_drawn_cover() {
    let f = fixture().await;
    let (id, _media) = f
        .library("music", &["Nobody Known/Lost & Tapes/01 - Hum.mp3"])
        .await;
    let artist = &f.top(id).await[0];
    let album = &f.children(&artist["id"]).await[0];
    let track = &f.children(&album["id"]).await[0];
    let url = album["poster_url"].as_str().expect("a drawn cover");
    // A song shows its album's; the artist, its own name.
    assert_eq!(track["poster_url"], album["poster_url"]);
    assert_ne!(artist["poster_url"], album["poster_url"]);
    let cover = call(&f.app, Method::GET, url, Some(&f.token), None).await;
    assert_eq!(cover.status(), StatusCode::OK);
    assert_eq!(cover.headers()["content-type"], "image/svg+xml");
    let body = axum::body::to_bytes(cover.into_body(), 1 << 20)
        .await
        .unwrap();
    let svg = String::from_utf8(body.to_vec()).unwrap();
    assert!(svg.contains(">Lost &amp; Tapes<"), "{svg}");
}

#[tokio::test]
async fn an_artist_is_not_matched_to_another_name() {
    let f = fixture().await;
    let (id, _media) = f
        .library("music", &["Pink/Funhouse/01 - So What.mp3"])
        .await;
    let artist = &f.top(id).await[0];
    assert_eq!(artist["title"], "Pink");
    assert_ne!(
        artist["metadata_status"], "matched",
        "Pink isn't Pink Floyd"
    );
    assert_eq!(artist["external_ids"], json!({}));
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
    // MusicBrainz has no artist pictures: the artist shows its newest album's cover.
    assert_eq!(artist["poster_url"], album["poster_url"]);
    // Read before the cover is served: serving it makes its hash, which changes its address.
    let track = &f.children(&album["id"]).await[0];
    let cover = call(
        &f.app,
        Method::GET,
        artist["poster_url"].as_str().unwrap(),
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(cover.status(), StatusCode::OK);
    assert_eq!(track["metadata_status"], "none");
    // A song has no cover of its own: it shows its album's, and takes its colours.
    assert_eq!(track["poster_url"], album["poster_url"]);
    assert!(album["colors"].is_object(), "{album}");
    assert_eq!(track["colors"], album["colors"]);

    let log = f.mock.log.lock().unwrap().clone();
    assert!(
        log.iter().all(|r| !r.contains("owner")),
        "no user data in provider requests"
    );
}

#[tokio::test]
async fn music_genres_come_from_musicbrainz_and_pass_down() {
    let f = fixture().await;
    let (id, _media) = f
        .library("music", &["Daft Punk/Discovery/01 - One More Time.mp3"])
        .await;
    let genres = |id: i64| {
        let db = f.state.db.clone();
        async move {
            sqlx::query_scalar::<_, String>("SELECT genres FROM items WHERE id = ?")
                .bind(id)
                .fetch_one(&db)
                .await
                .unwrap()
        }
    };
    let artist = f.top(id).await[0]["id"].as_i64().unwrap();
    let album = sqlx::query_scalar::<_, i64>("SELECT id FROM items WHERE parent_id = ?")
        .bind(artist)
        .fetch_one(&f.state.db)
        .await
        .unwrap();
    // Matched from searches, which carry no genres: a full lookup is waiting.
    let pending = || {
        let db = f.state.db.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "SELECT count(*) FROM items WHERE mb_genres_pending != 0 OR genre_pending != 0",
            )
            .fetch_one(&db)
            .await
            .unwrap()
        }
    };
    assert!(pending().await > 0);
    let library = format!("/api/v1/libraries/{id}");
    assert!(
        f.get(&library).await["stats"]["genres_reading"]
            .as_i64()
            .unwrap()
            > 0,
        "the library spins"
    );

    lithium_server::library::genres::pass(&f.state)
        .await
        .unwrap();
    assert_eq!(pending().await, 0);
    assert_eq!(
        f.get(&library).await["stats"]["genres_reading"],
        0,
        "and stops"
    );
    assert_eq!(
        genres(artist).await,
        r#"["french house","electronic"]"#,
        "MusicBrainz's curated genres"
    );
    assert_eq!(
        genres(album).await,
        r#"["electronic","house"]"#,
        "its most voted tags"
    );
    // The song has no genre tag: it shows its album's.
    let track = &f.get(&format!("/api/v1/items/{album}/children")).await[0];
    assert_eq!(track["genres"], json!(["electronic", "house"]));
    // The equalizer's list of styles counts inherited genres too.
    let listed = f.get("/api/v1/music/genres").await;
    assert!(
        listed
            .as_array()
            .unwrap()
            .iter()
            .any(|g| g["genre"] == "house" && g["tracks"] == 1),
        "{listed}"
    );

    // An album without genres shows its artist's; an artist without them takes its albums'.
    sqlx::query("UPDATE items SET genres = '[]' WHERE id = ?")
        .bind(album)
        .execute(&f.state.db)
        .await
        .unwrap();
    assert_eq!(
        f.get(&format!("/api/v1/items/{album}")).await["genres"],
        json!(["french house", "electronic"])
    );
    sqlx::query("UPDATE items SET genres = CASE id WHEN ? THEN '[]' ELSE '[\"disco\"]' END WHERE id IN (?, ?)")
        .bind(artist)
        .bind(artist)
        .bind(album)
        .execute(&f.state.db)
        .await
        .unwrap();
    lithium_server::library::genres::pass(&f.state)
        .await
        .unwrap();
    assert_eq!(genres(artist).await, r#"["disco"]"#);
}

#[tokio::test]
async fn albums_of_one_artist_are_matched_from_one_request() {
    let f = fixture().await;
    let (id, _media) = f
        .library(
            "music",
            &[
                "Daft Punk/Discovery/01 - One More Time.mp3",
                "Daft Punk/Homework/01 - Daftendirekt.mp3",
                "Daft Punk/Musique Vol. 1/01 - Musique.mp3",
            ],
        )
        .await;
    let artist = &f.top(id).await[0];
    let albums = f.children(&artist["id"]).await;
    let ids: Vec<&str> = albums
        .iter()
        .map(|a| {
            assert_eq!(a["metadata_status"], "matched", "{a}");
            a["external_ids"]["musicbrainz"].as_str().unwrap()
        })
        .collect();
    for id in ["rg-disc", "rg-home", "rg-musique"] {
        assert!(ids.contains(&id), "{ids:?}");
    }
    let log = f.mock.log.lock().unwrap().clone();
    let count = |part: &str| {
        log.iter()
            .filter(|r| r.starts_with("/mb/release-group?") && r.contains(part))
            .count()
    };
    assert_eq!(count("artist=mb-daft"), 1, "one browse for the artist");
    // Only the album missing from the browse is searched.
    assert_eq!(count("query="), 1, "{log:?}");
    // Homework's and Musique's covers are slow; matching went on meanwhile.
    assert!(MOST_SLOW_COVERS.load(Ordering::SeqCst) >= 2);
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
    // Stored compressed (JPEG, quality 85 by default) rather than the provider's PNG.
    assert_eq!(original.headers()[header::CONTENT_TYPE], "image/jpeg");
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

    // A browser that takes WebP gets it (JPEG when FFmpeg can't make it), varying on Accept.
    let webp =
        common::get_accepting(&f.app, &small_uri, &f.token, "image/avif,image/webp,*/*").await;
    assert_eq!(webp.headers()[header::VARY], "Accept");
    let expected = if common::ffmpeg_has_webp() {
        "image/webp"
    } else {
        "image/jpeg"
    };
    assert_eq!(webp.headers()[header::CONTENT_TYPE], expected);
    let decoded = image::load_from_memory(&common::text_bytes(webp).await).unwrap();
    assert_eq!(decoded.width(), 320);
    // Small slots get small buckets.
    let tiny = call(
        &f.app,
        Method::GET,
        &format!("{url}&width=90"),
        Some(&f.token),
        None,
    )
    .await;
    let decoded = image::load_from_memory(&common::text_bytes(tiny).await).unwrap();
    assert_eq!(decoded.width(), 96);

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
    assert_eq!(
        f.requests("/tmdb/search"),
        before,
        "refresh fetches by id, never searches"
    );
    let movie = &f.top(id).await[0];
    assert_eq!(
        movie["title"], "The Matrix Reloaded",
        "the hand-made match is kept"
    );
    assert_eq!(movie["metadata_status"], "matched");
}

#[tokio::test]
async fn metadata_settings_are_admin_only_and_key_is_write_only() {
    let f = fixture().await;
    let settings = f.get("/api/v1/settings/metadata").await;
    assert_eq!(
        settings,
        json!({ "tmdb_api_key_set": false, "language": "en-US", "tvdb_api_key_set": false, "tvdb_pin_set": false, "trakt_set": false, "simkl_set": false,
            "lastfm_api_key_set": false, "omdb_api_key_set": false, "omdb_total": 0, "omdb_scored": 0, "omdb_paused_until": null })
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
        json!({ "tmdb_api_key_set": true, "language": "fr-FR", "tvdb_api_key_set": false, "tvdb_pin_set": false, "trakt_set": false, "simkl_set": false,
            "lastfm_api_key_set": false, "omdb_api_key_set": false, "omdb_total": 0, "omdb_scored": 0, "omdb_paused_until": null })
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
    assert!(reset["rating_source"].is_null(), "{reset}");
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

async fn credits_of(f: &Fixture, item: &Value) -> Vec<(String, String, String)> {
    sqlx::query_as(
        "SELECT p.name, c.role, c.character FROM item_credits c JOIN people p ON p.id = c.person_id
         WHERE c.item_id = ? ORDER BY c.position",
    )
    .bind(item["id"].as_i64())
    .fetch_all(&f.state.db)
    .await
    .unwrap()
}

async fn set_keys(f: &Fixture, body: Value) {
    let response = call(
        &f.app,
        Method::PUT,
        "/api/v1/settings/metadata",
        Some(&f.token),
        Some(body),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    f.state.metadata.wait_idle().await;
}

#[tokio::test]
async fn movies_get_details_scores_and_credits() {
    let f = fixture().await;
    set_keys(
        &f,
        json!({ "tmdb_api_key": "test-key", "omdb_api_key": "omdb-key" }),
    )
    .await;
    let (id, _media) = f
        .library(
            "movies",
            &["The Matrix (1999).mkv", "Matrix Reloaded (2003).mkv"],
        )
        .await;
    until(
        &f,
        "(SELECT count(*) FROM items WHERE details_status = 'done') = 2",
    )
    .await;
    let movies = f.top(id).await;
    let matrix = movies.iter().find(|m| m["title"] == "The Matrix").unwrap();
    assert_eq!(matrix["runtime"], 136);
    assert_eq!(matrix["tagline"], "Welcome to the Real World.");
    let detail = f.get(&format!("/api/v1/items/{}", matrix["id"])).await;
    assert_eq!(
        detail["trailer"],
        json!({ "local": false, "youtube": "m4tr1x" })
    );
    assert_eq!(matrix["studios"], json!(["Warner Bros. Pictures"]));
    let scores: Vec<(String, f64)> = matrix["scores"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| {
            (
                s["source"].as_str().unwrap().to_owned(),
                s["value"].as_f64().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        scores,
        [
            ("tmdb".into(), 8.2),
            ("imdb".into(), 8.7),
            ("rotten_tomatoes".into(), 83.0),
            ("metacritic".into(), 73.0)
        ]
    );
    assert_eq!(matrix["content_rating"], "R");
    assert_eq!(
        credits_of(&f, matrix).await,
        [
            ("Keanu Reeves".into(), "actor".into(), "Neo".into()),
            (
                "Laurence Fishburne".into(),
                "actor".into(),
                "Morpheus".into()
            ),
            ("Lilly Wachowski".into(), "director".into(), String::new()),
            ("Lilly Wachowski".into(), "writer".into(), String::new()),
        ]
    );
    // The same actor in two movies is one person.
    let people: Vec<(String,)> =
        sqlx::query_as("SELECT name FROM people WHERE name = 'Keanu Reeves'")
            .fetch_all(&f.state.db)
            .await
            .unwrap();
    assert_eq!(people.len(), 1);
    let reloaded = movies
        .iter()
        .find(|m| m["title"] == "The Matrix Reloaded")
        .unwrap();
    assert_eq!(credits_of(&f, reloaded).await.len(), 1);
}

#[tokio::test]
async fn shows_merge_tmdb_tvmaze_and_tvdb() {
    let f = fixture().await;
    let (id, _media) = f
        .library(
            "shows",
            &["Breaking Bad/Season 1/Breaking Bad - S01E01.mkv"],
        )
        .await;
    // TVmaze alone, without any key.
    let show = &f.top(id).await[0];
    assert_eq!(
        show["scores"],
        json!([{ "source": "tvmaze", "value": 9.2, "max": 10.0 }])
    );
    assert_eq!(show["studios"], json!(["AMC"]));
    let names: Vec<String> = credits_of(&f, show)
        .await
        .into_iter()
        .map(|c| c.0)
        .collect();
    assert_eq!(names, ["Bryan Cranston", "Aaron Paul"]);

    // With TMDB and TVDB keys: TMDB credits first, other sources add ids and photos.
    set_keys(
        &f,
        json!({ "tmdb_api_key": "test-key", "tvdb_api_key": "tvdb-key", "tvdb_pin": "1234" }),
    )
    .await;
    let show = &f.top(id).await[0];
    let sources: Vec<&str> = show["scores"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["source"].as_str().unwrap())
        .collect();
    assert_eq!(sources, ["tmdb", "tvmaze"]);
    assert_eq!(show["content_rating"], "TV-MA", "TMDB's US rating first");
    assert_eq!(
        credits_of(&f, show).await,
        [
            (
                "Bryan Cranston".into(),
                "actor".into(),
                "Walter White".into()
            ),
            ("Vince Gilligan".into(), "creator".into(), String::new()),
        ]
    );
    let (tmdb, tvmaze, tvdb): (Option<String>, Option<String>, Option<String>) = sqlx::query_as(
        "SELECT tmdb_id, tvmaze_id, tvdb_id FROM people WHERE name = 'Bryan Cranston'",
    )
    .fetch_one(&f.state.db)
    .await
    .unwrap();
    assert_eq!(
        (tmdb.as_deref(), tvmaze.as_deref(), tvdb.as_deref()),
        (Some("17419"), Some("14245"), Some("501"))
    );
    // Aaron Paul is no longer credited (TMDB's list wins), so he is cleaned up.
    let (left,): (i64,) = sqlx::query_as("SELECT count(*) FROM people WHERE name = 'Aaron Paul'")
        .fetch_one(&f.state.db)
        .await
        .unwrap();
    assert_eq!(left, 0);
    assert_eq!(f.requests("/tvdb/login"), 1);
}

#[tokio::test]
async fn omdb_refusal_pauses_it_without_failing_details() {
    let f = fixture().await;
    set_keys(
        &f,
        json!({ "tmdb_api_key": "test-key", "omdb_api_key": "limited" }),
    )
    .await;
    let (id, _media) = f
        .library(
            "movies",
            &["The Matrix (1999).mkv", "Matrix Reloaded (2003).mkv"],
        )
        .await;
    let matrix = f
        .top(id)
        .await
        .into_iter()
        .find(|m| m["title"] == "The Matrix")
        .unwrap();
    assert_eq!(
        matrix["scores"].as_array().unwrap().len(),
        1,
        "TMDB score only"
    );
    assert_eq!(matrix["runtime"], 136);
    assert_eq!(
        f.requests("/omdb"),
        2,
        "the key's check, then paused after the first refusal"
    );
    let (due,): (i64,) = sqlx::query_as("SELECT count(*) FROM items WHERE omdb_checked_at IS NULL")
        .fetch_one(&f.state.db)
        .await
        .unwrap();
    assert_eq!(due, 2, "both titles are asked again once OMDb resumes");
}

fn sources(item: &Value) -> Vec<String> {
    item["scores"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["source"].as_str().unwrap().to_owned())
        .collect()
}

#[tokio::test]
async fn an_omdb_key_omdb_does_not_know_is_not_saved() {
    let f = fixture().await;
    let response = call(
        &f.app,
        Method::PUT,
        "/api/v1/settings/metadata",
        Some(&f.token),
        Some(json!({ "omdb_api_key": "typo" })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    assert_eq!(
        f.get("/api/v1/settings/metadata").await["omdb_api_key_set"],
        false
    );
}

#[tokio::test]
async fn omdb_scores_are_kept_through_a_pause_and_a_refresh() {
    let f = fixture().await;
    set_keys(
        &f,
        json!({ "tmdb_api_key": "test-key", "omdb_api_key": "omdb-key" }),
    )
    .await;
    let (id, _media) = f.library("movies", &["The Matrix (1999).mkv"]).await;
    until(
        &f,
        "(SELECT omdb_checked_at IS NOT NULL FROM items WHERE title = 'The Matrix')",
    )
    .await;
    let settings = f.get("/api/v1/settings/metadata").await;
    assert_eq!(
        (
            settings["omdb_total"].as_i64(),
            settings["omdb_scored"].as_i64()
        ),
        (Some(1), Some(1))
    );

    // A new key asks every title again; this one is refused, which pauses OMDb.
    set_keys(&f, json!({ "omdb_api_key": "limited" })).await;
    let settings = f.get("/api/v1/settings/metadata").await;
    assert_eq!(settings["omdb_scored"], 0, "the new key starts over");
    assert!(settings["omdb_paused_until"].is_string());

    let matrix = f.top(id).await.remove(0);
    let refresh = format!("/api/v1/items/{}/metadata/refresh", matrix["id"]);
    let response = call(&f.app, Method::POST, &refresh, Some(&f.token), None).await;
    assert_eq!(response.status(), StatusCode::ACCEPTED);
    f.state.metadata.wait_idle().await;
    let matrix = f.top(id).await.remove(0);
    assert_eq!(
        sources(&matrix),
        ["tmdb", "imdb", "rotten_tomatoes", "metacritic"],
        "a refresh while OMDb is paused keeps its scores"
    );
}

#[tokio::test]
async fn scores_of_titles_not_here_are_cached() {
    let f = fixture().await;
    let uri = "/api/v1/scores?imdb=tt0133093";
    assert_eq!(f.get(uri).await, json!([]), "no OMDb key");
    set_keys(&f, json!({ "omdb_api_key": "omdb-key" })).await;
    let first = f.get(uri).await;
    assert_eq!(
        sources(&json!({ "scores": first })),
        ["imdb", "rotten_tomatoes", "metacritic"]
    );
    assert_eq!(f.get(uri).await, first);
    assert_eq!(
        f.requests("/omdb"),
        2,
        "the key's check, then the second answer comes from the cache"
    );

    let bad = call(
        &f.app,
        Method::GET,
        "/api/v1/scores?imdb=matrix",
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(bad.status(), StatusCode::BAD_REQUEST);
    let anonymous = call(&f.app, Method::GET, uri, None, None).await;
    assert_eq!(anonymous.status(), StatusCode::UNAUTHORIZED);
}

/// Waits (up to 10 s) until `condition` (SQL, on the whole database) holds, then also for the
/// agent to be idle; panics with every item's state otherwise.
async fn until(f: &Fixture, condition: &str) {
    for _ in 0..500 {
        f.state.metadata.wait_idle().await;
        let (ok,): (bool,) = sqlx::query_as(sqlx::AssertSqlSafe(format!("SELECT {condition}")))
            .fetch_one(&f.state.db)
            .await
            .unwrap();
        if ok {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    let rows: Vec<(String, String, String)> =
        sqlx::query_as("SELECT title, metadata_status, details_status FROM items")
            .fetch_all(&f.state.db)
            .await
            .unwrap();
    panic!("never true: {condition}\n{rows:#?}");
}

async fn post(f: &Fixture, uri: &str, token: &str) -> (StatusCode, Value) {
    let response = call(&f.app, Method::POST, uri, Some(token), None).await;
    let status = response.status();
    (status, json(response).await)
}

#[tokio::test]
async fn item_credits_people_pages_and_photos() {
    let f = fixture().await;
    f.set_tmdb_key("test-key").await;
    let (id, _media) = f
        .library(
            "movies",
            &["The Matrix (1999).mkv", "Matrix Reloaded (2003).mkv"],
        )
        .await;
    until(
        &f,
        "(SELECT count(*) FROM items WHERE details_status = 'done') = 2",
    )
    .await;
    let movies = f.top(id).await;
    let matrix = movies.iter().find(|m| m["title"] == "The Matrix").unwrap();
    let reloaded = movies
        .iter()
        .find(|m| m["title"] == "The Matrix Reloaded")
        .unwrap();

    let detail = f.get(&format!("/api/v1/items/{}", matrix["id"])).await;
    let credits = detail["credits"].as_array().unwrap();
    let roles: Vec<_> = credits
        .iter()
        .map(|c| (c["name"].as_str().unwrap(), c["role"].as_str().unwrap()))
        .collect();
    assert_eq!(
        roles,
        [
            ("Keanu Reeves", "actor"),
            ("Laurence Fishburne", "actor"),
            ("Lilly Wachowski", "director"),
            ("Lilly Wachowski", "writer")
        ]
    );
    let keanu = &credits[0];
    assert_eq!(keanu["character"], "Neo");
    let photo = keanu["photo_url"].as_str().unwrap().to_owned();
    assert!(credits[1]["photo_url"].is_null());

    // The photo is downloaded on first view, then served from the cache.
    let response = call(
        &f.app,
        Method::GET,
        &format!("{photo}?width=160"),
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let image = image::load_from_memory(&common::text_bytes(response).await).unwrap();
    assert_eq!(image.width(), 160);
    let before = f.requests("/tmdbimg/keanu");
    call(&f.app, Method::GET, &photo, Some(&f.token), None).await;
    assert_eq!(f.requests("/tmdbimg/keanu"), before);
    assert_eq!(before, 1);

    // The person page lists both movies; a kids profile only sees the one rated for them.
    let person = f
        .get(&format!("/api/v1/people/{}", keanu["person_id"]))
        .await;
    assert_eq!(person["name"], "Keanu Reeves");
    let titles: Vec<_> = person["credits"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["item"]["title"].as_str().unwrap())
        .collect();
    assert_eq!(titles, ["The Matrix Reloaded", "The Matrix"]);
    assert_eq!(
        person["credits"][1]["roles"],
        json!([{ "role": "actor", "character": "Neo" }])
    );

    let rating = format!("/api/v1/items/{}/rating", reloaded["id"]);
    call(
        &f.app,
        Method::PUT,
        &rating,
        Some(&f.token),
        Some(json!({ "content_rating": "PG" })),
    )
    .await;
    let (kid_id, kid) = create_user(&f.app, &f.token, "kid", "user").await;
    let libs = json!({ "library_ids": [id] });
    call(
        &f.app,
        Method::PUT,
        &format!("/api/v1/users/{kid_id}/libraries"),
        Some(&f.token),
        Some(libs),
    )
    .await;
    call(
        &f.app,
        Method::PATCH,
        &format!("/api/v1/users/{kid_id}"),
        Some(&f.token),
        Some(json!({ "max_age": 12 })),
    )
    .await;
    let response = call(
        &f.app,
        Method::GET,
        &format!("/api/v1/people/{}", keanu["person_id"]),
        Some(&kid),
        None,
    )
    .await;
    let titles: Vec<_> = json(response).await["credits"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["item"]["title"].clone())
        .collect();
    assert_eq!(titles, [json!("The Matrix Reloaded")]);
    // Someone only in the R-rated movie is not found for the kid.
    let fishburne = credits[1]["person_id"].clone();
    let response = call(
        &f.app,
        Method::GET,
        &format!("/api/v1/people/{fishburne}"),
        Some(&kid),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
    assert_eq!(
        call(
            &f.app,
            Method::GET,
            "/api/v1/people/99999",
            Some(&f.token),
            None
        )
        .await
        .status(),
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn refresh_modes_for_items_libraries_and_everything() {
    let f = fixture().await;
    f.set_tmdb_key("test-key").await;
    let (movies, _m) = f
        .library(
            "movies",
            &["The Matrix (1999).mkv", "Nothing Known (2001).mkv"],
        )
        .await;
    let (shows, _s) = f
        .library(
            "shows",
            &["Breaking Bad/Season 1/Breaking Bad - S01E01.mkv"],
        )
        .await;

    until(
        &f,
        "NOT EXISTS (SELECT 1 FROM items WHERE metadata_status = 'pending' OR details_status = 'pending' AND metadata_status = 'matched' AND kind IN ('movie', 'show'))",
    )
    .await;
    // Fill in missing: only the unmatched movie (and anything without details) is queued.
    let (status, queued) = post(
        &f,
        &format!("/api/v1/libraries/{movies}/metadata/refresh"),
        &f.token,
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    assert_eq!(queued["items"], 1, "only the unmatched movie");
    f.settle(movies).await;

    // Replace everything: fetched again by id, never searched.
    let matrix_searches = || {
        f.mock
            .log
            .lock()
            .unwrap()
            .iter()
            .filter(|r| r.starts_with("/tmdb/search") && r.contains("Matrix"))
            .count()
    };
    let searches = matrix_searches();
    let details = f.requests("/tmdb/movie/603");
    let (_, queued) = post(
        &f,
        &format!("/api/v1/libraries/{movies}/metadata/refresh?mode=replace"),
        &f.token,
    )
    .await;
    assert_eq!(queued["items"], 2);
    f.settle(movies).await;
    assert_eq!(
        matrix_searches(),
        searches,
        "matched movies are not searched again"
    );
    assert!(
        f.requests("/tmdb/movie/603") >= details + 2,
        "match and details fetched again"
    );
    let matrix = f
        .top(movies)
        .await
        .into_iter()
        .find(|m| m["title"] == "The Matrix")
        .unwrap();
    assert_eq!(matrix["metadata_status"], "matched");

    // Everything: movies and the show with its season and episode.
    let (_, queued) = post(&f, "/api/v1/metadata/refresh?mode=replace", &f.token).await;
    assert_eq!(queued["items"], 2 + 3);
    f.settle(movies).await;
    f.settle(shows).await;
    let libraries = f.get("/api/v1/libraries").await;
    assert!(
        libraries
            .as_array()
            .unwrap()
            .iter()
            .all(|l| l["stats"]["metadata_refreshing"] == 0)
    );

    // An item: the show and its children.
    let show = &f.top(shows).await[0];
    let (_, queued) = post(
        &f,
        &format!("/api/v1/items/{}/metadata/refresh?mode=replace", show["id"]),
        &f.token,
    )
    .await;
    assert_eq!(queued["items"], 3);

    let (_, kid) = create_user(&f.app, &f.token, "kid", "user").await;
    assert_eq!(
        post(&f, "/api/v1/metadata/refresh", &kid).await.0,
        StatusCode::FORBIDDEN
    );
    let response = call(
        &f.app,
        Method::POST,
        "/api/v1/metadata/refresh?mode=everything",
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn fill_in_missing_does_nothing_when_complete() {
    let f = fixture().await;
    f.set_tmdb_key("test-key").await;
    let (movies, _m) = f.library("movies", &["The Matrix (1999).mkv"]).await;
    let before = f.mock.log.lock().unwrap().len();
    let (_, queued) = post(
        &f,
        &format!("/api/v1/libraries/{movies}/metadata/refresh"),
        &f.token,
    )
    .await;
    assert_eq!(queued["items"], 0);
    f.settle(movies).await;
    assert_eq!(
        f.mock.log.lock().unwrap().len(),
        before,
        "no provider called"
    );
}

/// Every file under `dir` with its content hash, for "nothing was changed" checks.
fn snapshot(dir: &std::path::Path) -> std::collections::BTreeMap<std::path::PathBuf, String> {
    use sha2::Digest;
    walkdir::WalkDir::new(dir)
        .into_iter()
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_file())
        .map(|e| {
            let bytes = std::fs::read(e.path()).unwrap();
            let hash: String = sha2::Sha256::digest(&bytes)
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect();
            (e.path().to_path_buf(), hash)
        })
        .collect()
}

fn png_bytes(width: u32, height: u32, red: u8) -> Vec<u8> {
    let mut bytes = Vec::new();
    image::RgbImage::from_pixel(width, height, image::Rgb([red, 40, 160]))
        .write_to(
            &mut std::io::Cursor::new(&mut bytes),
            image::ImageFormat::Png,
        )
        .unwrap();
    bytes
}

#[tokio::test]
async fn local_artwork_wins_and_media_folders_stay_untouched() {
    let f = fixture().await;
    f.set_tmdb_key("test-key").await;
    let media = tempfile::tempdir().unwrap();
    let movie_dir = media.path().join("The Matrix (1999)");
    std::fs::create_dir_all(&movie_dir).unwrap();
    std::fs::write(movie_dir.join("The Matrix (1999) 1080p.mkv"), "").unwrap();
    let local_poster = png_bytes(300, 450, 10);
    std::fs::write(movie_dir.join("Poster.JPG"), &local_poster).unwrap();
    std::fs::write(movie_dir.join("fanart.jpg"), png_bytes(640, 360, 20)).unwrap();
    let before = snapshot(media.path());

    let body = json!({ "name": "Movies", "kind": "movies", "folders": [media.path()] });
    let id = json(
        call(
            &f.app,
            Method::POST,
            "/api/v1/libraries",
            Some(&f.token),
            Some(body),
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();
    f.settle(id).await;
    let movie = &f.top(id).await[0];
    assert_eq!(movie["metadata_status"], "matched");
    assert_eq!(
        f.requests("/tmdbimg/matrix.png"),
        0,
        "no provider poster where a local one exists"
    );
    let url = movie["poster_url"].as_str().unwrap().to_owned();
    let served =
        common::text_bytes(call(&f.app, Method::GET, &url, Some(&f.token), None).await).await;
    assert_eq!(
        served, local_poster,
        "the original local file is served as is"
    );
    let resized = call(
        &f.app,
        Method::GET,
        &format!("{url}&width=160"),
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(
        image::load_from_memory(&common::text_bytes(resized).await)
            .unwrap()
            .width(),
        160
    );
    assert!(movie["backdrop_url"].is_string());
    assert!(movie["colors"].is_object(), "palette from the local poster");

    // Nothing was written into the media folder.
    assert_eq!(snapshot(media.path()), before);

    // Replacing the poster shows up at the next scan.
    std::thread::sleep(std::time::Duration::from_millis(1100));
    std::fs::write(movie_dir.join("Poster.JPG"), png_bytes(300, 450, 200)).unwrap();
    call(
        &f.app,
        Method::POST,
        &format!("/api/v1/libraries/{id}/scan"),
        Some(&f.token),
        None,
    )
    .await;
    f.settle(id).await;
    assert_ne!(f.top(id).await[0]["poster_url"].as_str().unwrap(), url);
}

#[tokio::test]
async fn albums_use_embedded_cover_art() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    let album = media.path().join("Daft Punk/Discovery");
    std::fs::create_dir_all(&album).unwrap();
    let cover = album.join("cover-source.png");
    std::fs::write(&cover, png_bytes(200, 200, 90)).unwrap();
    let track = album.join("01 - One More Time.mp3");
    let ok = std::process::Command::new("ffmpeg")
        .args([
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "sine=duration=1",
            "-i",
        ])
        .arg(&cover)
        .args([
            "-map",
            "0",
            "-map",
            "1",
            "-c:a",
            "libmp3lame",
            "-c:v",
            "png",
            "-id3v2_version",
            "3",
            "-disposition:v",
            "attached_pic",
        ])
        .arg(&track)
        .status()
        .is_ok_and(|s| s.success());
    if !ok {
        eprintln!("ffmpeg unavailable; skipping");
        return;
    }
    // Only the track: the cover must come from inside it.
    std::fs::remove_file(&cover).unwrap();
    let body = json!({ "name": "Music", "kind": "music", "folders": [media.path()] });
    let id = json(
        call(
            &f.app,
            Method::POST,
            "/api/v1/libraries",
            Some(&f.token),
            Some(body),
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();
    f.settle(id).await;
    let artist = &f.top(id).await[0];
    let albums = f.children(&artist["id"]).await;
    let url = albums[0]["poster_url"]
        .as_str()
        .expect("album has the embedded cover")
        .to_owned();
    let response = call(
        &f.app,
        Method::GET,
        &format!("{url}&width=160"),
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let image = image::load_from_memory(&common::text_bytes(response).await).unwrap();
    assert_eq!(image.width(), 160);
}

const MATRIX_NFO: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<movie>
  <title>Matrix (Director's Cut)</title>
  <year>1999</year>
  <plot>My own plot &amp; notes.</plot>
  <mpaa>PG</mpaa>
  <uniqueid type="tmdb">603</uniqueid>
  <genre>Cyberpunk</genre>
  <actor><name>Keanu Reeves</name><role>Thomas Anderson</role><tmdbid>6384</tmdbid></actor>
</movie>"#;

#[tokio::test]
async fn nfo_ids_match_exactly_and_nfo_info_wins() {
    let f = fixture().await;
    f.set_tmdb_key("test-key").await;
    let media = tempfile::tempdir().unwrap();
    let dir = media.path().join("Some Folder Name");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("whatever.1080p.mkv"), "").unwrap();
    std::fs::write(dir.join("whatever.1080p.nfo"), MATRIX_NFO).unwrap();
    let before = snapshot(media.path());
    let body = json!({ "name": "Movies", "kind": "movies", "folders": [media.path()] });
    let id = json(
        call(
            &f.app,
            Method::POST,
            "/api/v1/libraries",
            Some(&f.token),
            Some(body),
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();
    f.settle(id).await;

    assert_eq!(
        f.requests("/tmdb/search"),
        0,
        "matched by the NFO's TMDB id, without a search"
    );
    let movie = &f.top(id).await[0];
    assert_eq!(movie["metadata_status"], "matched");
    assert_eq!(
        movie["title"], "Matrix (Director's Cut)",
        "the NFO's title wins"
    );
    assert_eq!(movie["overview"], "My own plot & notes.");
    assert_eq!(movie["genres"], json!(["Cyberpunk"]));
    assert_eq!(
        movie["content_rating"], "PG",
        "the NFO's certification wins over TMDB's R"
    );
    assert_eq!(movie["runtime"], 136, "providers fill what the NFO lacks");
    assert_eq!(movie["external_ids"]["tmdb"], "603");
    let detail = f.get(&format!("/api/v1/items/{}", movie["id"])).await;
    assert_eq!(detail["credits"][0]["name"], "Keanu Reeves");
    assert_eq!(
        detail["credits"][0]["character"], "Thomas Anderson",
        "the NFO's cast comes first"
    );
    assert_eq!(snapshot(media.path()), before, "media folder untouched");

    // Editing the NFO is picked up at the next scan.
    std::thread::sleep(std::time::Duration::from_millis(1100));
    std::fs::write(
        dir.join("whatever.1080p.nfo"),
        MATRIX_NFO.replace("Director's Cut", "Remastered"),
    )
    .unwrap();
    call(
        &f.app,
        Method::POST,
        &format!("/api/v1/libraries/{id}/scan"),
        Some(&f.token),
        None,
    )
    .await;
    f.settle(id).await;
    assert_eq!(f.top(id).await[0]["title"], "Matrix (Remastered)");

    // So is one edited in place, then taken away, by the scan of its folder alone (what the folder's
    // watcher asks for; an edit in place doesn't change the folder's date).
    std::thread::sleep(std::time::Duration::from_millis(1100));
    let nfo = dir.join("whatever.1080p.nfo");
    std::fs::write(&nfo, MATRIX_NFO.replace("Director's Cut", "Open Matte")).unwrap();
    let scan = || f.state.scanner.scan_dirs(id, vec![dir.clone()]);
    scan().await.unwrap();
    f.settle(id).await;
    assert_eq!(f.top(id).await[0]["title"], "Matrix (Open Matte)");
    std::fs::remove_file(&nfo).unwrap();
    scan().await.unwrap();
    f.settle(id).await;
    let movie = &f.top(id).await[0];
    assert_eq!(movie["title"], "The Matrix", "the provider's title is back");
    assert_ne!(movie["overview"], "My own plot & notes.");
}

#[tokio::test]
async fn nfo_info_is_used_without_any_provider() {
    let f = fixture().await; // no TMDB key
    let media = tempfile::tempdir().unwrap();
    std::fs::write(media.path().join("Home Movie.mkv"), "").unwrap();
    std::fs::write(
        media.path().join("Home Movie.nfo"),
        "<movie><title>Summer 2019</title><plot>At the lake.</plot><mpaa>G</mpaa><year>2019</year></movie>",
    )
    .unwrap();
    let (show_dir, ep) = (
        media.path().join("shows/Breaking Bad"),
        "Breaking Bad - S01E01",
    );
    std::fs::create_dir_all(show_dir.join("Season 1")).unwrap();
    std::fs::write(show_dir.join("Season 1").join(format!("{ep}.mkv")), "").unwrap();
    std::fs::write(
        show_dir.join("tvshow.nfo"),
        "<tvshow><title>Breaking Bad</title><uniqueid type=\"tvdb\">81189</uniqueid></tvshow>",
    )
    .unwrap();

    let body = json!({ "name": "Movies", "kind": "movies", "folders": [media.path()] });
    let id = json(
        call(
            &f.app,
            Method::POST,
            "/api/v1/libraries",
            Some(&f.token),
            Some(body),
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();
    f.settle(id).await;
    let movie = f
        .top(id)
        .await
        .into_iter()
        .find(|m| m["title"] == "Summer 2019")
        .unwrap();
    assert_eq!(movie["metadata_status"], "local");
    assert_eq!(movie["overview"], "At the lake.");
    assert_eq!(
        movie["content_rating"], "G",
        "rated from the NFO even without TMDB"
    );

    let body = json!({ "name": "Shows", "kind": "shows", "folders": [media.path().join("shows")] });
    let shows = json(
        call(
            &f.app,
            Method::POST,
            "/api/v1/libraries",
            Some(&f.token),
            Some(body),
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();
    f.settle(shows).await;
    assert_eq!(
        f.requests("/tvmaze/search"),
        0,
        "matched through the NFO's TVDB id"
    );
    assert!(f.requests("/tvmaze/lookup/shows") >= 1);
    assert_eq!(f.top(shows).await[0]["external_ids"]["tvmaze"], "169");
}

async fn patch_library(f: &Fixture, id: i64, body: Value) -> StatusCode {
    let response = call(
        &f.app,
        Method::PATCH,
        &format!("/api/v1/libraries/{id}"),
        Some(&f.token),
        Some(body),
    )
    .await;
    let status = response.status();
    f.state.metadata.wait_idle().await;
    status
}

async fn served(f: &Fixture, url: &str) -> Vec<u8> {
    common::text_bytes(call(&f.app, Method::GET, url, Some(&f.token), None).await).await
}

#[tokio::test]
async fn artwork_storage_modes_move_artwork_and_only_touch_our_files() {
    let f = fixture().await;
    f.set_tmdb_key("test-key").await;
    let media = tempfile::tempdir().unwrap();
    let matrix_dir = media.path().join("The Matrix (1999)");
    let reloaded_dir = media.path().join("Matrix Reloaded (2003)");
    std::fs::create_dir_all(&matrix_dir).unwrap();
    std::fs::create_dir_all(&reloaded_dir).unwrap();
    std::fs::write(matrix_dir.join("The Matrix (1999).mkv"), "").unwrap();
    std::fs::write(reloaded_dir.join("Matrix Reloaded (2003).mkv"), "").unwrap();
    // The owner's own fanart for the first movie: never replaced or removed.
    let owners_fanart = png_bytes(640, 360, 7);
    std::fs::write(matrix_dir.join("fanart.jpg"), &owners_fanart).unwrap();

    let body = json!({ "name": "Movies", "kind": "movies", "folders": [media.path()] });
    let id = json(
        call(
            &f.app,
            Method::POST,
            "/api/v1/libraries",
            Some(&f.token),
            Some(body),
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();
    f.settle(id).await;
    let matrix = || async {
        f.top(id)
            .await
            .into_iter()
            .find(|m| m["title"] == "The Matrix")
            .unwrap()
    };

    // Server cache (default): compressed JPEG in the data folder, nothing in the media folder.
    let item = matrix().await;
    let cached = f
        .data
        .path()
        .join(format!("images/{}/poster.jpg", item["id"]));
    let stored = image::load_from_memory(&std::fs::read(&cached).unwrap()).unwrap();
    assert!(stored.width() <= 1000);
    assert!(!matrix_dir.join("poster.jpg").exists());

    // Next to the media: poster.jpg appears, the cache copy goes, the owner's fanart stays.
    assert_eq!(
        patch_library(&f, id, json!({ "artwork_storage": "media" })).await,
        StatusCode::OK
    );
    let written = matrix_dir.join("poster.jpg");
    assert!(written.exists(), "poster written next to the media");
    assert!(!cached.exists(), "server copy removed");
    assert_eq!(
        std::fs::read(matrix_dir.join("fanart.jpg")).unwrap(),
        owners_fanart
    );
    let item = matrix().await;
    assert_eq!(
        served(&f, item["poster_url"].as_str().unwrap()).await,
        std::fs::read(&written).unwrap()
    );
    let ledger: Vec<(String,)> = sqlx::query_as("SELECT path FROM written_files ORDER BY path")
        .fetch_all(&f.state.db)
        .await
        .unwrap();
    assert!(
        ledger.iter().all(|(p,)| !p.ends_with("fanart.jpg")),
        "the owner's file is not in the ledger"
    );

    // NFO files too, readable by Kodi (and by Lithium).
    assert_eq!(
        patch_library(&f, id, json!({ "write_nfo": true })).await,
        StatusCode::OK
    );
    let nfo_path = matrix_dir.join("The Matrix (1999).nfo");
    let nfo =
        lithium_server::metadata::nfo::parse(&std::fs::read_to_string(&nfo_path).unwrap()).unwrap();
    assert_eq!(
        (nfo.title.as_deref(), nfo.tmdb.as_deref()),
        (Some("The Matrix"), Some("603"))
    );

    // The owner replaces the written poster of the second movie: from now on it's theirs.
    let reloaded_poster = reloaded_dir.join("poster.jpg");
    let owners_poster = png_bytes(300, 450, 99);
    std::fs::write(&reloaded_poster, &owners_poster).unwrap();

    // Don't store: our files go (the edited one stays), images come from the provider on demand.
    assert_eq!(
        patch_library(&f, id, json!({ "artwork_storage": "none" })).await,
        StatusCode::OK
    );
    assert!(!written.exists(), "our unchanged poster removed");
    assert_eq!(
        std::fs::read(&reloaded_poster).unwrap(),
        owners_poster,
        "the edited poster stays"
    );
    assert!(nfo_path.exists(), "NFO writing is still on");
    let item = matrix().await;
    let before = f.requests("/tmdbimg/matrix.png");
    let url = format!("{}&width=320", item["poster_url"].as_str().unwrap());
    assert_eq!(
        image::load_from_memory(&served(&f, &url).await)
            .unwrap()
            .width(),
        320
    );
    served(&f, &url).await;
    assert_eq!(
        f.requests("/tmdbimg/matrix.png"),
        before + 1,
        "fetched once, then from memory"
    );

    // NFO writing off: our NFO goes.
    assert_eq!(
        patch_library(&f, id, json!({ "write_nfo": false })).await,
        StatusCode::OK
    );
    assert!(!nfo_path.exists());

    // Back to the server cache.
    assert_eq!(
        patch_library(&f, id, json!({ "artwork_storage": "cache" })).await,
        StatusCode::OK
    );
    assert!(
        f.data
            .path()
            .join(format!("images/{}/poster.jpg", item["id"]))
            .exists()
    );
    assert_eq!(
        std::fs::read(matrix_dir.join("fanart.jpg")).unwrap(),
        owners_fanart
    );
    assert_eq!(std::fs::read(&reloaded_poster).unwrap(), owners_poster);
    let files: Vec<String> = walkdir::WalkDir::new(media.path())
        .into_iter()
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_file())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();
    let mut files = files;
    files.sort();
    assert_eq!(
        files,
        [
            "Matrix Reloaded (2003).mkv",
            "The Matrix (1999).mkv",
            "fanart.jpg",
            "poster.jpg"
        ]
    );
}

#[tokio::test]
async fn quality_changes_and_read_only_folders() {
    let f = fixture().await;
    f.set_tmdb_key("test-key").await;
    let (id, media) = f
        .library("movies", &["The Matrix (1999)/The Matrix (1999).mkv"])
        .await;
    let item = &f.top(id).await[0];
    let cached = f.data.path().join(format!("images/{}", item["id"]));

    // Keep originals: the provider's PNG as is.
    let before = f.requests("/tmdbimg/matrix.png");
    assert_eq!(
        patch_library(&f, id, json!({ "artwork_quality": null })).await,
        StatusCode::OK
    );
    assert!(cached.join("poster.png").exists(), "original kept");
    assert_eq!(
        f.requests("/tmdbimg/matrix.png"),
        before + 1,
        "a compressed copy can't give the original back"
    );
    // Back to 70: compressed from the original copy, no download needed.
    assert_eq!(
        patch_library(&f, id, json!({ "artwork_quality": 70 })).await,
        StatusCode::OK
    );
    assert!(cached.join("poster.jpg").exists());
    assert_eq!(f.requests("/tmdbimg/matrix.png"), before + 1);
    let quality: (Option<i64>,) = sqlx::query_as("SELECT artwork_quality FROM items WHERE id = ?")
        .bind(item["id"].as_i64())
        .fetch_one(&f.state.db)
        .await
        .unwrap();
    assert_eq!(quality.0, Some(70));

    assert_eq!(
        patch_library(&f, id, json!({ "artwork_quality": 30 })).await,
        StatusCode::BAD_REQUEST
    );

    // A folder Lithium can't write to: refused, nothing changes.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(media.path(), std::fs::Permissions::from_mode(0o555)).unwrap();
        let status = patch_library(&f, id, json!({ "artwork_storage": "media" })).await;
        std::fs::set_permissions(media.path(), std::fs::Permissions::from_mode(0o755)).unwrap();
        assert_eq!(status, StatusCode::BAD_REQUEST);
        let library = f.get(&format!("/api/v1/libraries/{id}")).await;
        assert_eq!(library["artwork_storage"], "cache");
    }
}

#[tokio::test]
async fn doubtful_matches_are_scored_listed_confirmed_and_fixed() {
    let f = fixture().await;
    let (library, media) = f
        .library("movies", &["SEVEN (2020)/SEVEN (2020).mkv"])
        .await;
    // The file runs 127 minutes (as the background analysis would have read).
    sqlx::query("UPDATE media_files SET probe = '{\"container\":\"mkv\",\"duration\":7620.0,\"bitrate\":null,\"video\":[],\"audio\":[],\"subtitles\":[]}'")
        .execute(&f.state.db)
        .await
        .unwrap();
    f.set_tmdb_key("test-key").await;
    f.state.metadata.wait_idle().await;

    // Runtime and popularity beat the file's year; the year is the reason to check it.
    let movie = &f.top(library).await[0];
    assert_eq!(movie["title"], "Se7en", "{movie}");
    let id = movie["id"].as_i64().unwrap();
    let detail = f.get(&format!("/api/v1/items/{id}")).await;
    assert!(
        detail["match_notes"]
            .as_array()
            .unwrap()
            .iter()
            .any(|n| n == "year differs: file 2020, match 1995"),
        "{detail}"
    );
    assert_eq!(detail["match_checked"], false);
    assert_eq!(detail["match_alternative"]["title"], "Seven");

    let matches = f.get("/api/v1/matches").await;
    assert_eq!(matches["total"], 1, "{matches}");
    assert_eq!(matches["items"][0]["title"], "Se7en");
    assert!(
        matches["items"][0]["file"]
            .as_str()
            .unwrap()
            .ends_with("SEVEN (2020).mkv")
    );

    // Searching by hand: best first, the current match marked.
    let found = f
        .get(&format!(
            "/api/v1/items/{id}/metadata/candidates?q=SEVEN&year=2020"
        ))
        .await;
    let found = found.as_array().unwrap();
    assert_eq!(found.len(), 2);
    assert!(
        found
            .iter()
            .any(|c| c["provider_id"] == "807" && c["current"] == true)
    );

    // "Looks right" takes it off the list.
    let response = call(
        &f.app,
        Method::POST,
        &format!("/api/v1/items/{id}/metadata/confirm"),
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(f.get("/api/v1/matches").await["total"], 0);

    // Choosing another by hand is certain and checked.
    let body = json!({ "provider_id": "2020" });
    let response = call(
        &f.app,
        Method::PUT,
        &format!("/api/v1/items/{id}/metadata/match"),
        Some(&f.token),
        Some(body),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let detail = f.get(&format!("/api/v1/items/{id}")).await;
    assert_eq!(
        (
            detail["title"].as_str(),
            detail["match_confidence"].as_i64()
        ),
        (Some("Seven"), Some(100))
    );
    assert_eq!(detail["match_notes"], json!([]));
    assert_eq!(f.get("/api/v1/matches").await["total"], 0);

    // An old match (no saved fix) never judged is weighed on refresh: kept, but flagged with the
    // better one. A saved fix is a choice, never second-guessed, so this one's NFO goes first.
    std::fs::remove_file(media.path().join("SEVEN (2020)/SEVEN (2020).nfo")).unwrap();
    sqlx::query("UPDATE items SET local_nfo = NULL, match_saved_to = NULL WHERE id = ?")
        .bind(id)
        .execute(&f.state.db)
        .await
        .unwrap();
    sqlx::query("UPDATE items SET match_confidence = NULL, match_checked = 0 WHERE id = ?")
        .bind(id)
        .execute(&f.state.db)
        .await
        .unwrap();
    let response = call(
        &f.app,
        Method::POST,
        &format!("/api/v1/items/{id}/metadata/refresh"),
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::ACCEPTED);
    f.state.metadata.wait_idle().await;
    let detail = f.get(&format!("/api/v1/items/{id}")).await;
    assert_eq!(detail["title"], "Seven", "a refresh never changes a match");
    assert!(
        detail["match_notes"]
            .as_array()
            .unwrap()
            .iter()
            .any(|n| n == "Se7en (1995) fits better"),
        "{detail}"
    );
    assert_eq!(detail["match_alternative"]["provider_id"], "807");
    assert_eq!(f.get("/api/v1/matches").await["total"], 1);

    // "Look for wrong matches" queues the never-judged ones and weighs them the same way,
    // without fetching their info again.
    sqlx::query("UPDATE items SET match_confidence = NULL, match_notes = NULL, match_alternative = NULL WHERE id = ?")
        .bind(id)
        .execute(&f.state.db)
        .await
        .unwrap();
    let fetched = f.requests("/tmdb/movie/2020");
    let response = call(
        &f.app,
        Method::POST,
        "/api/v1/matches/check",
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::ACCEPTED);
    assert_eq!(json(response).await["items"], 1);
    f.state.metadata.wait_idle().await;
    assert_eq!(
        f.requests("/tmdb/movie/2020"),
        fetched + 1,
        "only the candidates' runtime lookup: its info isn't fetched again"
    );
    let matches = f.get("/api/v1/matches").await;
    assert_eq!(
        (matches["checking"].as_i64(), matches["matching"].as_i64()),
        (Some(0), Some(0))
    );
    let detail = f.get(&format!("/api/v1/items/{id}")).await;
    assert_eq!(detail["metadata_status"], "matched");
    assert_eq!(detail["title"], "Seven");
    assert!(
        detail["match_notes"]
            .as_array()
            .unwrap()
            .iter()
            .any(|n| n == "Se7en (1995) fits better"),
        "{detail}"
    );

    // Admins only.
    let (_, sam) = common::create_user(&f.app, &f.token, "sam", "user").await;
    for uri in [
        "/api/v1/matches".to_owned(),
        format!("/api/v1/items/{id}/metadata/candidates"),
    ] {
        let response = call(&f.app, Method::GET, &uri, Some(&sam), None).await;
        assert_eq!(response.status(), StatusCode::FORBIDDEN, "{uri}");
    }
}

#[tokio::test]
async fn fixed_matches_are_saved_next_to_the_media_and_come_back() {
    use std::os::unix::fs::PermissionsExt;
    let f = fixture().await;
    f.set_tmdb_key("test-key").await;
    let (library, media) = f
        .library(
            "movies",
            &[
                "SEVEN (2020)/SEVEN (2020).mkv",
                "The Matrix (1999)/The Matrix (1999).mkv",
            ],
        )
        .await;
    // The Matrix has the owner's own NFO, with a wrong id and their own plot.
    let owner_nfo = media.path().join("The Matrix (1999)/movie.nfo");
    std::fs::write(
        &owner_nfo,
        "<movie>\n  <title>The Matrix</title>\n  <plot>Mine.</plot>\n  <uniqueid type=\"tmdb\" default=\"true\">604</uniqueid>\n</movie>\n",
    )
    .unwrap();
    f.state.scanner.request(library);
    f.settle(library).await;
    // Titles found by their file, whatever they are matched to.
    let id_of = |file: &'static str| {
        let db = f.state.db.clone();
        async move {
            sqlx::query_scalar::<_, i64>("SELECT item_id FROM media_files WHERE path LIKE '%' || ?")
                .bind(file)
                .fetch_one(&db)
                .await
                .unwrap()
        }
    };
    let fix = |id: i64, provider: &'static str| {
        let f = &f;
        async move {
            let body = json!({ "provider_id": provider });
            let uri = format!("/api/v1/items/{id}/metadata/match");
            json(call(&f.app, Method::PUT, &uri, Some(&f.token), Some(body)).await).await
        }
    };
    let tmdb_line = |id: &str| format!("<uniqueid type=\"tmdb\" default=\"true\">{id}</uniqueid>");

    // No NFO yet: a small one with the ids is written next to the film.
    let seven = id_of("SEVEN (2020).mkv").await;
    let detail = fix(seven, "807").await;
    assert_eq!(detail["match_saved_to"], "SEVEN (2020).nfo", "{detail}");
    let written =
        std::fs::read_to_string(media.path().join("SEVEN (2020)/SEVEN (2020).nfo")).unwrap();
    assert!(written.contains(&tmdb_line("807")), "{written}");

    // The owner's NFO: only its ids change.
    let matrix = id_of("The Matrix (1999).mkv").await;
    let detail = fix(matrix, "603").await;
    assert_eq!(detail["match_saved_to"], "movie.nfo");
    assert_eq!(
        std::fs::read_to_string(&owner_nfo).unwrap(),
        format!(
            "<movie>\n  {}\n  <uniqueid type=\"imdb\" default=\"false\">tt0133093</uniqueid>\n  <title>The Matrix</title>\n  <plot>Mine.</plot>\n</movie>\n",
            tmdb_line("603")
        )
    );

    // With NFO writing off, a refresh keeps the saved fix.
    let uri = format!("/api/v1/items/{seven}/metadata/refresh?mode=replace");
    let response = call(&f.app, Method::POST, &uri, Some(&f.token), None).await;
    assert_eq!(response.status(), StatusCode::ACCEPTED);
    f.state.metadata.wait_idle().await;
    assert!(media.path().join("SEVEN (2020)/SEVEN (2020).nfo").exists());

    // The library removed and added again: both come back as fixed, without a search.
    let response = call(
        &f.app,
        Method::DELETE,
        &format!("/api/v1/libraries/{library}"),
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    let searches = f.requests("/tmdb/search");
    let body = json!({ "name": "Movies again", "kind": "movies", "folders": [media.path()] });
    let again = json(
        call(
            &f.app,
            Method::POST,
            "/api/v1/libraries",
            Some(&f.token),
            Some(body),
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();
    f.settle(again).await;
    let tmdb: Vec<String> = f
        .top(again)
        .await
        .iter()
        .map(|i| i["external_ids"]["tmdb"].as_str().unwrap_or("").to_owned())
        .collect();
    assert!(
        tmdb.contains(&"807".to_owned()) && tmdb.contains(&"603".to_owned()),
        "{tmdb:?}"
    );
    assert_eq!(
        f.requests("/tmdb/search"),
        searches,
        "matched from the NFOs, no search"
    );

    // A folder that can't be written keeps the fix on the server.
    let seven = id_of("SEVEN (2020).mkv").await;
    std::fs::remove_file(media.path().join("SEVEN (2020)/SEVEN (2020).nfo")).unwrap();
    sqlx::query("UPDATE items SET local_nfo = NULL WHERE id = ?")
        .bind(seven)
        .execute(&f.state.db)
        .await
        .unwrap();
    let folder = media.path().join("SEVEN (2020)");
    std::fs::set_permissions(&folder, std::fs::Permissions::from_mode(0o555)).unwrap();
    let detail = fix(seven, "2020").await;
    std::fs::set_permissions(&folder, std::fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(detail["title"], "Seven");
    assert!(detail["match_saved_to"].is_null(), "{detail}");
}

#[tokio::test]
async fn a_confirmed_album_is_saved_in_album_nfo_and_read_back() {
    let f = fixture().await;
    let (library, media) = f
        .library("music", &["Daft Punk/Discovery/01 - One More Time.mp3"])
        .await;
    let artist = &f.top(library).await[0];
    let album = f.children(&artist["id"]).await[0]["id"].as_i64().unwrap();
    let response = call(
        &f.app,
        Method::POST,
        &format!("/api/v1/items/{album}/metadata/confirm"),
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(json(response).await["match_saved_to"], "album.nfo");
    let written =
        std::fs::read_to_string(media.path().join("Daft Punk/Discovery/album.nfo")).unwrap();
    assert!(
        written.contains("<musicbrainzreleasegroupid>rg-disc</musicbrainzreleasegroupid>"),
        "{written}"
    );

    // Added again: the album is matched from its NFO.
    call(
        &f.app,
        Method::DELETE,
        &format!("/api/v1/libraries/{library}"),
        Some(&f.token),
        None,
    )
    .await;
    let body = json!({ "name": "Music again", "kind": "music", "folders": [media.path()] });
    let again = json(
        call(
            &f.app,
            Method::POST,
            "/api/v1/libraries",
            Some(&f.token),
            Some(body),
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();
    f.settle(again).await;
    assert!(
        f.requests("/mb/release-group/rg-disc") > 0,
        "album.nfo was read"
    );
    let artist = &f.top(again).await[0];
    let album = &f.children(&artist["id"]).await[0];
    assert_eq!(album["external_ids"]["musicbrainz"], "rg-disc");
}

#[tokio::test]
async fn pictures_are_made_ahead_and_counted() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    let movie_dir = media.path().join("Alien (1979)");
    std::fs::create_dir_all(&movie_dir).unwrap();
    std::fs::write(movie_dir.join("Alien (1979).mkv"), "").unwrap();
    std::fs::write(movie_dir.join("poster.jpg"), png_bytes(600, 900, 10)).unwrap();
    std::fs::write(movie_dir.join("fanart.jpg"), png_bytes(2400, 1350, 20)).unwrap();
    let body = json!({ "name": "Movies", "kind": "movies", "folders": [media.path()] });
    let id = json(
        call(
            &f.app,
            Method::POST,
            "/api/v1/libraries",
            Some(&f.token),
            Some(body),
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();
    f.settle(id).await;
    let stats = |libraries: Value| {
        libraries
            .as_array()
            .unwrap()
            .iter()
            .find(|l| l["id"] == id)
            .unwrap()["stats"]["images_generating"]
            .clone()
    };
    // Found next to the media: waiting for its sizes, and counted.
    assert_eq!(stats(f.get("/api/v1/libraries").await), 1);

    lithium_server::library::pictures::pass(&f.state)
        .await
        .unwrap();
    assert_eq!(stats(f.get("/api/v1/libraries").await), 0);
    let movie = &f.top(id).await[0];
    let dir = f.data.path().join(format!("images/{}", movie["id"]));
    let made: Vec<String> = std::fs::read_dir(&dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    for width in [96, 160, 240, 320, 480] {
        assert!(
            made.iter()
                .any(|n| n.starts_with("local-poster-") && n.ends_with(&format!("_w{width}.jpg"))),
            "poster {width}: {made:?}"
        );
    }
    for width in [1280, 1920] {
        assert!(made.iter().any(|n| n.starts_with("local-backdrop-") && n.ends_with(&format!("_w{width}.jpg"))), "backdrop {width}: {made:?}");
    }
    if common::ffmpeg_has_webp() {
        assert!(made.iter().any(|n| n.ends_with("_w96.webp")), "{made:?}");
    }
}

/// The average colour of the ThumbHash in a picture's URL (`h`), if it has one.
fn url_hash(url: &Value) -> Option<(f32, f32, f32)> {
    use base64::Engine;
    let (_, hash) = url.as_str()?.split_once("&h=")?;
    let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(hash)
        .unwrap();
    let (r, g, b, _) = thumbhash::thumb_hash_to_average_rgba(&bytes).unwrap();
    Some((r, g, b))
}

#[tokio::test]
async fn pictures_carry_their_thumbhash_until_they_change() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    let movie_dir = media.path().join("Alien (1979)");
    std::fs::create_dir_all(&movie_dir).unwrap();
    std::fs::write(movie_dir.join("Alien (1979).mkv"), "").unwrap();
    std::fs::write(movie_dir.join("poster.jpg"), png_bytes(600, 900, 10)).unwrap();
    std::fs::write(movie_dir.join("fanart.jpg"), png_bytes(1280, 720, 250)).unwrap();
    let body = json!({ "name": "Movies", "kind": "movies", "folders": [media.path()] });
    let id = json(
        call(
            &f.app,
            Method::POST,
            "/api/v1/libraries",
            Some(&f.token),
            Some(body),
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();
    f.settle(id).await;
    assert!(url_hash(&f.top(id).await[0]["poster_url"]).is_none());
    lithium_server::library::pictures::pass(&f.state)
        .await
        .unwrap();

    // Each picture's own colours, in its URL, which still serves it.
    let movie = f.top(id).await[0].clone();
    let (r, _, b) = url_hash(&movie["poster_url"]).expect("a poster's hash");
    assert!(r < 0.2 && b > 0.5, "a blue poster: {r} {b}");
    let (r, _, b) = url_hash(&movie["backdrop_url"]).expect("a backdrop's hash");
    assert!(r > 0.8 && b > 0.5, "a pink backdrop: {r} {b}");
    let url = movie["poster_url"].as_str().unwrap();
    let response = call(&f.app, Method::GET, url, Some(&f.token), None).await;
    assert_eq!(response.status(), StatusCode::OK);

    // Another picture in its place: the old one's hash is gone at once.
    sqlx::query("UPDATE items SET local_mtime = local_mtime + 1")
        .execute(&f.state.db)
        .await
        .unwrap();
    let movie = f.top(id).await[0].clone();
    assert!(url_hash(&movie["poster_url"]).is_none(), "{movie}");
    assert!(url_hash(&movie["backdrop_url"]).is_none(), "{movie}");

    // Served without one (as a picture the library doesn't store): made then.
    let url = movie["poster_url"].as_str().unwrap();
    call(&f.app, Method::GET, url, Some(&f.token), None).await;
    for _ in 0..100 {
        if url_hash(&f.top(id).await[0]["poster_url"]).is_some() {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    panic!("no hash after the picture was served");
}

#[tokio::test]
async fn titles_with_a_poster_always_get_their_colors() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    let movie_dir = media.path().join("Brave (2012)");
    std::fs::create_dir_all(&movie_dir).unwrap();
    std::fs::write(movie_dir.join("Brave (2012).mkv"), "").unwrap();
    std::fs::write(movie_dir.join("poster.jpg"), png_bytes(300, 450, 200)).unwrap();
    let body = json!({ "name": "Cartoons", "kind": "movies", "folders": [media.path()] });
    let id = json(
        call(
            &f.app,
            Method::POST,
            "/api/v1/libraries",
            Some(&f.token),
            Some(body),
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();
    f.settle(id).await;
    // Colours lost, whatever the reason (a share out of reach at the scan, an older version)…
    sqlx::query("UPDATE items SET colors = NULL, images_pending = 0")
        .execute(&f.state.db)
        .await
        .unwrap();
    assert!(f.top(id).await[0]["colors"].is_null());

    // …come back at the next start, with no scan.
    lithium_server::library::pictures::queue_missing_colors(&f.state)
        .await
        .unwrap();
    lithium_server::library::pictures::pass(&f.state)
        .await
        .unwrap();
    let movie = &f.top(id).await[0];
    assert!(
        movie["colors"].is_object(),
        "colours from the poster: {movie}"
    );
}

#[tokio::test]
async fn a_model_finds_what_the_file_name_hides() {
    let f = fixture().await;
    f.set_tmdb_key("test-key").await;
    let model = json(
        call(
            &f.app,
            Method::POST,
            "/api/v1/models",
            Some(&f.token),
            Some(json!({ "name": "Claude", "kind": "anthropic", "endpoint": format!("{}/ai", f.mock.base), "model": "claude-opus-5-5", "api_key": "sk-test" })),
        )
        .await,
    )
    .await;
    let set = call(
        &f.app,
        Method::PUT,
        "/api/v1/matches/ai",
        Some(&f.token),
        Some(json!({ "model_id": model["id"] })),
    )
    .await;
    assert_eq!(set.status(), StatusCode::OK);

    let (id, _media) = f
        .library(
            "movies",
            &["Neo.Wakes.1999.1080p.mkv", "Something Else (2010).mkv"],
        )
        .await;
    let movies = f.top(id).await;
    let neo = movies
        .iter()
        .find(|m| m["external_ids"]["tmdb"] == "603")
        .expect("found by the model");
    assert_eq!(neo["metadata_status"], "matched");
    assert_eq!(neo["title"], "The Matrix");
    let other = movies.iter().find(|m| m["id"] != neo["id"]).unwrap();
    assert_eq!(other["metadata_status"], "unmatched");
    assert_eq!(f.requests("/ai/"), 2, "each title asked once");

    // Marked as an AI match, as sure as the model (90), listed to review.
    let review = f.get("/api/v1/matches/ai/review").await;
    assert_eq!(review["total"], 1, "{review}");
    assert_eq!(review["items"][0]["id"], neo["id"]);
    assert_eq!(review["items"][0]["confidence"], 90);
    assert_eq!(review["confidences"], json!([90]));
    // Validated from 95 up: not this one; from 85 up: it leaves the list.
    for (at_least, validated, left) in [(95, 0, 1), (85, 1, 0)] {
        let done = json(
            call(
                &f.app,
                Method::POST,
                "/api/v1/matches/ai/validate",
                Some(&f.token),
                Some(json!({ "at_least": at_least })),
            )
            .await,
        )
        .await;
        assert_eq!(done["items"], validated, "{done}");
        assert_eq!(f.get("/api/v1/matches/ai/review").await["total"], left);
    }
    let matches = f.get("/api/v1/matches").await;
    assert_eq!(
        (matches["unmatched"].as_i64(), matches["matching"].as_i64()),
        (Some(1), Some(0))
    );

    // Refreshed again with the same model: not asked twice.
    let refresh = call(
        &f.app,
        Method::POST,
        &format!("/api/v1/libraries/{id}/metadata/refresh"),
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(refresh.status(), StatusCode::ACCEPTED);
    f.settle(id).await;
    assert_eq!(f.requests("/ai/"), 2, "not asked again");

    // Asked to, it tries the unmatched ones again.
    let run = call(
        &f.app,
        Method::POST,
        "/api/v1/matches/ai/run",
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(run.status(), StatusCode::ACCEPTED);
    assert_eq!(json(run).await["items"], 1);
    f.settle(id).await;
    assert_eq!(f.requests("/ai/"), 3);
}

#[tokio::test]
async fn a_model_that_is_down_leaves_titles_unmatched() {
    let f = fixture().await;
    f.set_tmdb_key("test-key").await;
    let model = json(
        call(
            &f.app,
            Method::POST,
            "/api/v1/models",
            Some(&f.token),
            Some(json!({ "name": "Local", "kind": "ollama", "endpoint": "http://127.0.0.1:9/v1", "model": "llama3.2" })),
        )
        .await,
    )
    .await;
    call(
        &f.app,
        Method::PUT,
        "/api/v1/matches/ai",
        Some(&f.token),
        Some(json!({ "model_id": model["id"] })),
    )
    .await;
    let (id, _media) = f.library("movies", &["Neo.Wakes.1999.1080p.mkv"]).await;
    assert_eq!(f.top(id).await[0]["metadata_status"], "unmatched");

    // Without a model, nothing is asked and running it is refused.
    call(
        &f.app,
        Method::PUT,
        "/api/v1/matches/ai",
        Some(&f.token),
        Some(json!({ "model_id": null })),
    )
    .await;
    let run = call(
        &f.app,
        Method::POST,
        "/api/v1/matches/ai/run",
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(run.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn matching_pauses_before_its_next_title_and_a_cancel_leaves_the_rest() {
    let f = fixture().await;
    f.set_tmdb_key("test-key").await;
    // Fewer than a batch.
    let names: Vec<String> = (0..40)
        .map(|n| format!("Unknown Film {n} (1999).mkv"))
        .collect();
    let names: Vec<&str> = names.iter().map(String::as_str).collect();
    f.library("movies", &names).await;
    f.state.metadata.wait_idle().await;
    sqlx::query("UPDATE items SET metadata_status = 'pending', provider_id = NULL")
        .execute(&f.state.db)
        .await
        .unwrap();
    let matching = || {
        let jobs = f.state.jobs.list().jobs;
        jobs.into_iter().find(|j| j.id == "matching")
    };
    f.state.metadata.request();
    // Its batch is under way once a first title is done.
    while !matching().is_some_and(|j| j.done > 0) {
        assert!(f.state.metadata.is_running(), "it ended before the pause");
        tokio::task::yield_now().await;
    }
    assert!(f.state.jobs.pause("matching", true));
    // The titles under way finish, then nothing moves.
    tokio::time::sleep(std::time::Duration::from_secs(1)).await;
    let held = matching().expect("still there, paused");
    assert_eq!(held.state, "paused");
    assert!(held.left > 0);
    tokio::time::sleep(std::time::Duration::from_secs(1)).await;
    assert_eq!(matching().unwrap().left, held.left);

    // Cancelled while paused: the titles it hadn't reached aren't looked up.
    let stamps = || async {
        sqlx::query_as::<_, (i64, Option<String>)>(
            "SELECT id, metadata_updated_at FROM items ORDER BY id",
        )
        .fetch_all(&f.state.db)
        .await
        .unwrap()
    };
    let before = stamps().await;
    let cancelled = call(
        &f.app,
        Method::POST,
        "/api/v1/activity/matching/cancel",
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(cancelled.status(), StatusCode::OK);
    f.state.metadata.wait_idle().await;
    assert_eq!(stamps().await, before);
    assert!(matching().is_none());
}

#[tokio::test]
async fn jobs_report_matching_and_take_cancel_and_pause() {
    use lithium_server::jobs::Control;
    let f = fixture().await;
    lithium_server::jobs::follow(f.state.clone());
    f.set_tmdb_key("test-key").await;
    let (id, _media) = f.library("movies", &["The Matrix (1999).mkv"]).await;
    let ran_in = |activity: &serde_json::Value, name: &str| {
        activity["finished"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["name"] == name && r["outcome"] == "done")
    };
    // The jobs follower records a finished job from its event, a moment after the work itself.
    let mut activity = f.get("/api/v1/activity").await;
    for _ in 0..50 {
        if ran_in(&activity, "Matching titles") && ran_in(&activity, "Scanning movies") {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        activity = f.get("/api/v1/activity").await;
    }
    let ran = |name: &str| ran_in(&activity, name);
    assert!(ran("Matching titles"), "{activity}");
    assert!(
        ran("Scanning movies"),
        "the scan, followed from its events: {activity}"
    );

    // A wrong-matches check queued, then cancelled: the title stays matched as it was.
    let movie = f.top(id).await[0]["id"].as_i64().unwrap();
    sqlx::query("UPDATE items SET metadata_status = 'pending', match_check = 1 WHERE id = ?")
        .bind(movie)
        .execute(&f.state.db)
        .await
        .unwrap();
    f.state.jobs.start(
        "checking",
        "Looking for wrong matches",
        1,
        &[Control::Cancel, Control::Pause],
    );
    let post = |uri: String, token: String| {
        let app = f.app.clone();
        async move { call(&app, Method::POST, &uri, Some(&token), None).await }
    };
    let paused = json(post("/api/v1/activity/checking/pause".into(), f.token.clone()).await).await;
    assert_eq!(paused["jobs"][0]["state"], "paused");
    let resumed =
        json(post("/api/v1/activity/checking/resume".into(), f.token.clone()).await).await;
    assert_eq!(resumed["jobs"][0]["state"], "running");
    assert_eq!(
        post("/api/v1/activity/checking/cancel".into(), f.token.clone())
            .await
            .status(),
        StatusCode::OK
    );
    let (status, check): (String, i64) =
        sqlx::query_as("SELECT metadata_status, match_check FROM items WHERE id = ?")
            .bind(movie)
            .fetch_one(&f.state.db)
            .await
            .unwrap();
    assert_eq!((status.as_str(), check), ("matched", 0));
    // The worker's next look ends it as cancelled.
    f.state.metadata.request();
    f.state.metadata.wait_idle().await;
    let activity = f.get("/api/v1/activity").await;
    assert_eq!(activity["finished"][0]["name"], "Looking for wrong matches");
    assert_eq!(activity["finished"][0]["outcome"], "cancelled");

    // Only the controls a job takes; only running jobs; admins only.
    f.state
        .jobs
        .start("artwork", "Saving artwork", 3, &[Control::Pause]);
    assert_eq!(
        post("/api/v1/activity/artwork/cancel".into(), f.token.clone())
            .await
            .status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        post("/api/v1/activity/nothing/pause".into(), f.token.clone())
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
    let (_, sam) = create_user(&f.app, &f.token, "sam", "user").await;
    let response = call(&f.app, Method::GET, "/api/v1/activity", Some(&sam), None).await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn a_clip_picture_is_a_frame_of_its_video() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    let path = media.path().join("Sunset clip.mkv");
    if !sample_video(&path) {
        return;
    }
    let body = json!({ "name": "Clips", "kind": "other", "folders": [media.path()] });
    let id = json(
        call(
            &f.app,
            Method::POST,
            "/api/v1/libraries",
            Some(&f.token),
            Some(body),
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();
    f.settle(id).await;
    let clip = &f.top(id).await[0];
    assert_eq!(clip["kind"], "video");
    let url = format!("{}&width=160", clip["poster_url"].as_str().unwrap());

    let response = call(&f.app, Method::GET, &url, Some(&f.token), None).await;
    assert_eq!(response.status(), StatusCode::OK);
    let frame = image::load_from_memory(&common::text_bytes(response).await).unwrap();
    assert_eq!((frame.width(), frame.height()), (160, 120));
}

#[tokio::test]
async fn each_person_reads_descriptions_in_their_language() {
    let f = fixture().await;
    f.set_tmdb_key("test-key").await;
    let (id, _media) = f
        .library(
            "movies",
            &["The Matrix (1999).mkv", "Matrix Reloaded (2003).mkv"],
        )
        .await;
    let (_, other) = create_user(&f.app, &f.token, "other", "admin").await;
    let body = json!({ "content_language": "fr-FR" });
    let response = call(
        &f.app,
        Method::PATCH,
        "/api/v1/me",
        Some(&f.token),
        Some(body),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    f.state.metadata.wait_idle().await;

    let by_title = |items: Vec<Value>, tmdb: &str| {
        items
            .into_iter()
            .find(|i| i["external_ids"]["tmdb"] == tmdb)
            .unwrap()
    };
    let matrix = by_title(f.top(id).await, "603");
    assert_eq!(matrix["title"], "Matrix");
    assert_eq!(matrix["overview"], "Neo se réveille.");
    let item = f.get(&format!("/api/v1/items/{}", matrix["id"])).await;
    assert_eq!(item["tagline"], "Bienvenue dans le monde réel.");
    // No French summary: the server's English one.
    let reloaded = by_title(f.top(id).await, "604");
    assert_eq!(reloaded["overview"], "More Neo.");

    let theirs = json(
        call(
            &f.app,
            Method::GET,
            &format!("/api/v1/items/{}", matrix["id"]),
            Some(&other),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(theirs["title"], "The Matrix");
    assert_eq!(theirs["overview"], "Neo wakes up.");

    // Fetched once: another run asks TMDB nothing more.
    let asked = f.requests("/tmdb/movie/603?language=fr-FR");
    f.state.metadata.request();
    f.state.metadata.wait_idle().await;
    assert_eq!(f.requests("/tmdb/movie/603?language=fr-FR"), asked);
}

#[tokio::test]
async fn films_of_a_box_set_make_a_collection_and_admins_make_their_own() {
    let f = fixture().await;
    f.set_tmdb_key("test-key").await;
    let (library, _media) = f
        .library(
            "movies",
            &["The Matrix (1999).mkv", "Matrix Reloaded (2003).mkv"],
        )
        .await;
    f.state.metadata.wait_idle().await;

    // The box set, its films by year.
    let collections = f
        .get(&format!("/api/v1/libraries/{library}/collections"))
        .await;
    assert_eq!(collections.as_array().unwrap().len(), 1, "{collections}");
    let matrix = &collections[0];
    assert_eq!(matrix["name"], "The Matrix Collection");
    assert_eq!(matrix["kind"], "auto");
    assert_eq!(matrix["item_count"], 2);
    let detail = f
        .get(&format!("/api/v1/collections/{}", matrix["id"]))
        .await;
    let titles: Vec<&str> = detail["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["title"].as_str().unwrap())
        .collect();
    assert_eq!(titles, ["The Matrix", "The Matrix Reloaded"]);
    let first = detail["items"][0]["id"].as_i64().unwrap();
    let of_item = f.get(&format!("/api/v1/items/{first}/collections")).await;
    assert_eq!(of_item[0]["name"], "The Matrix Collection");

    // A manual collection, filled by hand; a box set isn't.
    let made = call(
        &f.app,
        Method::POST,
        &format!("/api/v1/libraries/{library}/collections"),
        Some(&f.token),
        Some(json!({ "name": "  Saturday nights ", "summary": "For the weekend" })),
    )
    .await;
    assert_eq!(made.status(), StatusCode::CREATED);
    let mine = json(made).await;
    assert_eq!(mine["name"], "Saturday nights");
    assert_eq!(mine["kind"], "manual");
    let add = format!("/api/v1/collections/{}/items/{first}", mine["id"]);
    assert_eq!(
        call(&f.app, Method::PUT, &add, Some(&f.token), None)
            .await
            .status(),
        StatusCode::NO_CONTENT
    );
    let detail = f.get(&format!("/api/v1/collections/{}", mine["id"])).await;
    assert_eq!(detail["item_count"], 1);
    let into_box_set = format!("/api/v1/collections/{}/items/{first}", matrix["id"]);
    assert_eq!(
        call(&f.app, Method::PUT, &into_box_set, Some(&f.token), None)
            .await
            .status(),
        StatusCode::CONFLICT
    );
    assert_eq!(
        call(&f.app, Method::DELETE, &add, Some(&f.token), None)
            .await
            .status(),
        StatusCode::NO_CONTENT
    );

    // A smart collection: films from 2000 on, within this library whatever the rules say.
    let smart = call(&f.app, Method::POST, &format!("/api/v1/libraries/{library}/collections"), Some(&f.token),
        Some(json!({ "name": "Newer", "rules": { "kinds": ["music"], "libraries": [999], "year_from": 2000 } }))).await;
    assert_eq!(smart.status(), StatusCode::CREATED);
    let smart = json(smart).await;
    assert_eq!(smart["kind"], "smart");
    assert_eq!(smart["rules"]["kinds"], json!(["movie"]));
    let detail = f.get(&format!("/api/v1/collections/{}", smart["id"])).await;
    assert_eq!(
        detail["items"][0]["title"], "The Matrix Reloaded",
        "{detail}"
    );
    assert_eq!(detail["item_count"], 1);

    // Deleting a collection leaves its titles; a user can't change collections.
    let gone = call(
        &f.app,
        Method::DELETE,
        &format!("/api/v1/collections/{}", mine["id"]),
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(gone.status(), StatusCode::NO_CONTENT);
    assert_eq!(f.top(library).await.len(), 2);
    let (_, user) = common::create_user(&f.app, &f.token, "mia", "user").await;
    let refused = call(
        &f.app,
        Method::DELETE,
        &format!("/api/v1/collections/{}", smart["id"]),
        Some(&user),
        None,
    )
    .await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn fields_edited_by_hand_stay_through_refreshes_until_unlocked() {
    let f = fixture().await;
    f.set_tmdb_key("test-key").await;
    let (library, _media) = f.library("movies", &["The Matrix (1999).mkv"]).await;
    f.state.metadata.wait_idle().await;
    let id = f.top(library).await[0]["id"].as_i64().unwrap();
    let path = format!("/api/v1/items/{id}/metadata");
    let edit = |body: Value| call(&f.app, Method::PATCH, &path, Some(&f.token), Some(body));

    let edited = edit(json!({
        "title": "  The Matrix (Director’s notes) ", "overview": "My own words.", "year": 2000,
        "genres": ["Cyberpunk", " cyberpunk", ""], "tags": ["Kids ok", "Rewatch"],
    }))
    .await;
    assert_eq!(edited.status(), StatusCode::OK);
    let edited = json(edited).await;
    assert_eq!(edited["title"], "The Matrix (Director’s notes)");
    assert_eq!(edited["genres"], json!(["Cyberpunk"]));
    assert_eq!(edited["tags"], json!(["Kids ok", "Rewatch"]));
    assert_eq!(
        edited["locked"],
        json!(["title", "year", "overview", "genres"])
    );

    // A full refresh keeps what was edited, and fills the rest.
    let refreshed = call(
        &f.app,
        Method::POST,
        &format!("{path}/refresh?mode=replace"),
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(refreshed.status(), StatusCode::ACCEPTED);
    f.state.metadata.wait_idle().await;
    let item = f.get(&format!("/api/v1/items/{id}")).await;
    assert_eq!(item["title"], "The Matrix (Director’s notes)");
    assert_eq!(item["overview"], "My own words.");
    assert_eq!(item["year"], 2000);
    assert_eq!(item["tags"], json!(["Kids ok", "Rewatch"]));

    // Someone reading French still gets the edited title, and TMDB's French summary is mine too.
    let me = call(
        &f.app,
        Method::PATCH,
        "/api/v1/me",
        Some(&f.token),
        Some(json!({ "content_language": "fr-FR" })),
    )
    .await;
    assert_eq!(me.status(), StatusCode::OK);
    f.state.metadata.wait_idle().await;
    let item = f.get(&format!("/api/v1/items/{id}")).await;
    assert_eq!(item["title"], "The Matrix (Director’s notes)");
    assert_eq!(item["overview"], "My own words.");

    // Unlocked, the summary comes back from TMDB.
    let unlocked = json(edit(json!({ "unlock": ["overview"] })).await).await;
    assert_eq!(unlocked["locked"], json!(["title", "year", "genres"]));
    f.state.metadata.wait_idle().await;
    let item = f.get(&format!("/api/v1/items/{id}")).await;
    assert_eq!(item["overview"], "Neo se réveille.");
    assert_eq!(item["title"], "The Matrix (Director’s notes)");

    // Bad values, unknown fields; users can't edit.
    for bad in [
        json!({ "year": 12 }),
        json!({ "air_date": "1999-02-31" }),
        json!({ "title": " " }),
        json!({ "unlock": ["poster"] }),
    ] {
        assert_eq!(
            edit(bad.clone()).await.status(),
            StatusCode::BAD_REQUEST,
            "{bad}"
        );
    }
    assert_eq!(
        edit(json!({ "rating": 5 })).await.status(),
        StatusCode::UNPROCESSABLE_ENTITY
    );
    let (_, user) = create_user(&f.app, &f.token, "mia", "user").await;
    let refused = call(
        &f.app,
        Method::PATCH,
        &path,
        Some(&user),
        Some(json!({ "title": "Mine" })),
    )
    .await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);
}
