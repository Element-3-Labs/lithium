//! Watch histories: linking Trakt and Simkl with a device code and syncing both ways, Letterboxd's
//! diary from its feed, and its export imported and exported.

use crate::common;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::extract::Path;
use axum::http::{Method, Request, StatusCode, header};
use axum::routing::{get, post};
use common::{call, setup_owner};
use lithium_server::metadata::ProviderUrls;
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};
use tower::ServiceExt;

#[derive(Clone, Default)]
struct Stub {
    /// What was posted, by path.
    posted: Arc<Mutex<Vec<(String, Value)>>>,
    approved: Arc<AtomicBool>,
}

impl Stub {
    fn posted(&self, path: &str) -> Vec<Value> {
        let posted = self.posted.lock().unwrap();
        posted
            .iter()
            .filter(|(p, _)| p == path)
            .map(|(_, b)| b.clone())
            .collect()
    }
}

const FEED: &str = r#"<?xml version="1.0"?><rss xmlns:letterboxd="https://letterboxd.com" xmlns:tmdb="https://themoviedb.org"><channel>
<item><title>Paddington, 2014 - ★★★½</title><letterboxd:watchedDate>2024-03-01</letterboxd:watchedDate>
<letterboxd:filmTitle>Paddington</letterboxd:filmTitle><letterboxd:filmYear>2014</letterboxd:filmYear>
<letterboxd:memberRating>3.5</letterboxd:memberRating><tmdb:movieId>116149</tmdb:movieId></item>
</channel></rss>"#;

async fn stub() -> (String, Stub) {
    let stub = Stub::default();
    let record = |path: &'static str, stub: Stub| {
        post(move |axum::Json(body): axum::Json<Value>| async move {
            stub.posted.lock().unwrap().push((path.to_owned(), body));
            axum::Json(json!({}))
        })
    };
    let approved = stub.clone();
    let simkl_approved = stub.clone();
    let movie = |title: &str, year: i64, tmdb: i64| json!({ "title": title, "year": year, "ids": { "tmdb": tmdb } });
    let heat = movie("Heat", 1995, 949);
    let paddington = movie("Paddington", 2014, 116_149);
    let show = json!({ "title": "Noise Show", "ids": { "tvdb": 5 } });
    let (h1, h2, p1, s1, s2) = (
        heat.clone(),
        heat.clone(),
        paddington.clone(),
        show.clone(),
        show.clone(),
    );
    let app = Router::new()
        // Trakt
        .route("/oauth/device/code", post(|| async {
            axum::Json(json!({ "device_code": "dev", "user_code": "ABCD", "verification_url": "https://trakt.example/activate", "interval": 1, "expires_in": 600 }))
        }))
        .route("/oauth/device/token", post(move |axum::Json(body): axum::Json<Value>| async move {
            assert_eq!((body["code"].as_str(), body["client_secret"].as_str()), (Some("dev"), Some("sec")));
            if !approved.approved.load(Ordering::SeqCst) {
                return (StatusCode::BAD_REQUEST, axum::Json(json!({})));
            }
            (StatusCode::OK, axum::Json(json!({ "access_token": "acc", "refresh_token": "ref", "expires_in": 7_776_000, "created_at": chrono::Utc::now().timestamp() })))
        }))
        .route("/users/settings", get(|| async { axum::Json(json!({ "user": { "username": "ana" } })) })
            // Simkl's is a POST.
            .post(|| async { axum::Json(json!({ "user": { "name": "bo" } })) }))
        .route("/sync/watched/movies", get(move || async move { axum::Json(json!([{ "last_watched_at": "2024-01-02T10:00:00.000Z", "movie": h1 }])) }))
        .route("/sync/watched/shows", get(move || async move {
            axum::Json(json!([{ "show": s1, "seasons": [{ "number": 1, "episodes": [{ "number": 1, "last_watched_at": "2024-01-03T10:00:00.000Z" }] }] }]))
        }))
        .route("/sync/ratings/movies", get(move || async move { axum::Json(json!([{ "rating": 8, "rated_at": "2024-01-02T11:00:00.000Z", "movie": h2 }])) }))
        .route("/sync/ratings/shows", get(|| async { axum::Json(json!([])) }))
        .route("/sync/watchlist/movies", get(move || async move { axum::Json(json!([{ "listed_at": "2024-01-04T00:00:00.000Z", "movie": p1 }])) }))
        .route("/sync/watchlist/shows", get(|| async { axum::Json(json!([])) }))
        .route("/sync/history", record("history", stub.clone()))
        .route("/sync/ratings", record("ratings", stub.clone()))
        .route("/sync/watchlist", record("watchlist", stub.clone()))
        // Simkl
        .route("/oauth/pin", get(|| async {
            axum::Json(json!({ "result": "OK", "device_code": "DEVICE_CODE", "user_code": "PQRS", "verification_url": "https://simkl.example/pin/", "interval": 1, "expires_in": 900 }))
        }))
        .route("/oauth/pin/{code}", get(move |Path(code): Path<String>| async move {
            assert_eq!(code, "PQRS");
            if simkl_approved.approved.load(Ordering::SeqCst) {
                axum::Json(json!({ "result": "OK", "access_token": "simkl-token" }))
            } else {
                axum::Json(json!({ "result": "KO", "message": "Authorization pending" }))
            }
        }))
        .route("/sync/all-items/movies", get(move || async move {
            axum::Json(json!({ "movies": [
                { "status": "completed", "last_watched_at": "2024-01-05T10:00:00Z", "user_rating": 6, "movie": heat },
                { "status": "plantowatch", "added_to_watchlist_at": "2024-01-06T10:00:00Z", "movie": paddington },
            ] }))
        }))
        .route("/sync/all-items/shows", get(move || async move {
            axum::Json(json!({ "shows": [{ "status": "watching", "show": s2, "seasons": [{ "number": 1, "episodes": [{ "number": 1, "watched_at": "2024-01-07T10:00:00Z" }] }] }] }))
        }))
        .route("/sync/add-to-list", record("add-to-list", stub.clone()))
        // Letterboxd
        .route("/{member}/rss/", get(|Path(member): Path<String>| async move {
            if member == "ana" {
                (StatusCode::OK, FEED)
            } else {
                (StatusCode::NOT_FOUND, "")
            }
        }));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(axum::serve(listener, app).into_future());
    (base, stub)
}

struct Fixture {
    app: Router,
    state: AppState,
    owner: String,
    stub: Stub,
    heat: i64,
    paddington: i64,
    pilot: i64,
    _data: tempfile::TempDir,
}

async fn fixture() -> Fixture {
    let (base, stub) = stub().await;
    let offline = "http://127.0.0.1:9".to_owned();
    let urls = ProviderUrls {
        tmdb_api: offline.clone(),
        tmdb_images: offline.clone(),
        tvmaze_api: offline.clone(),
        musicbrainz_api: offline.clone(),
        cover_art: offline.clone(),
        tvdb_api: offline.clone(),
        omdb_api: offline.clone(),
        opensubtitles_api: offline.clone(),
        listenbrainz_api: offline.clone(),
        lrclib_api: offline.clone(),
        trakt_api: base.clone(),
        simkl_api: base.clone(),
        letterboxd: base,
        radio_browser: offline.clone(),
        sonic_model: "http://127.0.0.1:9".into(),
        hugging_face: "http://127.0.0.1:9".into(),
        lastfm_api: offline.clone(),
        lastfm_auth: offline,
    };
    let data = tempfile::tempdir().unwrap();
    let state = AppState::open_with(data.path(), urls).await.unwrap();
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let library = async |kind: &str| -> i64 {
        sqlx::query_scalar(
            "INSERT INTO libraries (name, kind, created_at, last_scan_at)
             VALUES (?1, ?1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z') RETURNING id",
        )
        .bind(kind)
        .fetch_one(&state.db)
        .await
        .unwrap()
    };
    let insert = async |library: i64,
                        parent: Option<i64>,
                        kind: &str,
                        title: &str,
                        year: Option<i64>,
                        index: Option<i64>,
                        ids: &str|
           -> i64 {
        sqlx::query_scalar(
            "INSERT INTO items (library_id, parent_id, kind, title, sort_title, match_key, metadata_status, added_at, year, index_number, external_ids)
             VALUES (?, ?, ?, ?, ?, ?, 'matched', '2026-01-01T00:00:00Z', ?, ?, ?) RETURNING id",
        )
        .bind(library)
        .bind(parent)
        .bind(kind)
        .bind(title)
        .bind(title)
        .bind(format!("{kind}:{title}"))
        .bind(year)
        .bind(index)
        .bind(ids)
        .fetch_one(&state.db)
        .await
        .unwrap()
    };
    let (movies, shows) = (library("movies").await, library("shows").await);
    let heat = insert(
        movies,
        None,
        "movie",
        "Heat",
        Some(1995),
        None,
        r#"{"tmdb":"949"}"#,
    )
    .await;
    let paddington = insert(
        movies,
        None,
        "movie",
        "Paddington",
        Some(2014),
        None,
        r#"{"tmdb":"116149"}"#,
    )
    .await;
    let show = insert(
        shows,
        None,
        "show",
        "Noise Show",
        Some(2020),
        None,
        r#"{"thetvdb":"5"}"#,
    )
    .await;
    let season = insert(shows, Some(show), "season", "Season 1", None, Some(1), "{}").await;
    let pilot = insert(shows, Some(season), "episode", "Pilot", None, Some(1), "{}").await;
    Fixture {
        app,
        state,
        owner,
        stub,
        heat,
        paddington,
        pilot,
        _data: data,
    }
}

impl Fixture {
    async fn call(&self, method: Method, uri: &str, body: Option<Value>) -> (StatusCode, Value) {
        let response = call(&self.app, method, uri, Some(&self.owner), body).await;
        let status = response.status();
        let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        (
            status,
            serde_json::from_slice(&bytes)
                .unwrap_or_else(|_| json!(String::from_utf8_lossy(&bytes))),
        )
    }

    async fn upload(&self, uri: &str, body: &str) -> (StatusCode, Value) {
        let request = Request::builder()
            .method(Method::POST)
            .uri(uri)
            .header(header::AUTHORIZATION, format!("Bearer {}", self.owner))
            .header(header::CONTENT_TYPE, "text/csv")
            .body(Body::from(body.to_owned()))
            .unwrap();
        let response = self.app.clone().oneshot(request).await.unwrap();
        let status = response.status();
        let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        (
            status,
            serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        )
    }

    async fn watched(&self, item: i64) -> bool {
        sqlx::query_scalar("SELECT coalesce((SELECT watched FROM user_item_state WHERE user_id = 1 AND item_id = ?), 0)")
            .bind(item)
            .fetch_one(&self.state.db)
            .await
            .unwrap()
    }

    async fn rating(&self, item: i64) -> Option<f64> {
        sqlx::query_scalar("SELECT rating FROM user_ratings WHERE user_id = 1 AND item_id = ?")
            .bind(item)
            .fetch_optional(&self.state.db)
            .await
            .unwrap()
    }

    async fn later(&self) -> Vec<i64> {
        sqlx::query_scalar(
            "SELECT e.item_id FROM playlist_items e JOIN playlists p ON p.id = e.playlist_id WHERE p.owner_id = 1 AND p.kind = 'later'",
        )
        .fetch_all(&self.state.db)
        .await
        .unwrap()
    }

    /// The link of `kind` once its first sync (started when linked) is done.
    async fn synced(&self, kind: &str) -> Value {
        for _ in 0..100 {
            let (_, all) = self.call(Method::GET, "/api/v1/me/tracking", None).await;
            let link = all["linked"]
                .as_array()
                .unwrap()
                .iter()
                .find(|l| l["kind"] == kind)
                .cloned();
            if let Some(link) =
                link.filter(|l| !l["synced_at"].is_null() || !l["last_error"].is_null())
            {
                return link;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        panic!("{kind} never synced");
    }
}

#[tokio::test]
async fn trakt_links_with_a_device_code_and_syncs_both_ways() {
    let f = fixture().await;
    let (_, all) = f.call(Method::GET, "/api/v1/me/tracking", None).await;
    assert_eq!(all["trakt_available"], false);
    let (status, _) = f
        .call(Method::POST, "/api/v1/me/tracking/trakt/device", None)
        .await;
    assert_eq!(status, StatusCode::CONFLICT, "no app key yet");
    let keys = json!({ "trakt_client_id": "id", "trakt_client_secret": "sec" });
    assert_eq!(
        f.call(Method::PUT, "/api/v1/settings/metadata", Some(keys))
            .await
            .0,
        StatusCode::OK
    );

    let (status, device) = f
        .call(Method::POST, "/api/v1/me/tracking/trakt/device", None)
        .await;
    assert_eq!(status, StatusCode::OK, "{device}");
    assert_eq!(
        (device["user_code"].as_str(), device["url"].as_str()),
        (Some("ABCD"), Some("https://trakt.example/activate"))
    );
    let link = json!({ "code": device["device_code"] });
    let (status, _) = f
        .call(Method::PUT, "/api/v1/me/tracking/trakt", Some(link.clone()))
        .await;
    assert_eq!(status, StatusCode::CONFLICT, "not approved yet");
    f.stub.approved.store(true, Ordering::SeqCst);
    let (status, all) = f
        .call(Method::PUT, "/api/v1/me/tracking/trakt", Some(link))
        .await;
    assert_eq!(status, StatusCode::OK, "{all}");
    assert_eq!(all["linked"][0]["name"], "ana");

    // The first sync brings Trakt's watched titles, ratings and watchlist here, and sends nothing back.
    let first = f.synced("trakt").await;
    assert!(first["last_error"].is_null(), "{first}");
    assert!(f.watched(f.heat).await && f.watched(f.pilot).await);
    assert_eq!(f.rating(f.heat).await, Some(8.0));
    assert_eq!(f.later().await, [f.paddington]);
    assert_eq!(first["sync_sent"], 0);
    assert!(f.stub.posted("history").is_empty());

    // Watched and rated here: sent on the next sync.
    let (status, body) = f
        .call(
            Method::PUT,
            &format!("/api/v1/items/{}/progress", f.paddington),
            Some(json!({ "position": 199.0, "duration": 200.0 })),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    sqlx::query("INSERT INTO user_ratings (user_id, item_id, rating, rated_at) VALUES (1, ?, 9, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))")
        .bind(f.paddington)
        .execute(&f.state.db)
        .await
        .unwrap();
    let (status, all) = f
        .call(Method::POST, "/api/v1/me/tracking/trakt/sync", None)
        .await;
    assert_eq!(status, StatusCode::OK);
    assert!(all["linked"][0]["last_error"].is_null(), "{all}");
    let history = f.stub.posted("history");
    assert_eq!(history.len(), 1, "{history:?}");
    assert_eq!(history[0]["movies"][0]["ids"], json!({ "tmdb": 116149 }));
    assert!(
        history[0]["movies"][0]["watched_at"]
            .as_str()
            .unwrap()
            .starts_with("20")
    );
    assert_eq!(f.stub.posted("ratings")[0]["movies"][0]["rating"], 9);

    // Unlinked: nothing more is synced, what it brought stays.
    assert_eq!(
        f.call(Method::DELETE, "/api/v1/me/tracking/trakt", None)
            .await
            .0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        f.call(Method::POST, "/api/v1/me/tracking/trakt/sync", None)
            .await
            .0,
        StatusCode::NOT_FOUND
    );
    assert!(f.watched(f.heat).await);
}

#[tokio::test]
async fn simkl_links_with_a_pin_and_brings_its_lists() {
    let f = fixture().await;
    let keys = json!({ "simkl_client_id": "sid" });
    f.call(Method::PUT, "/api/v1/settings/metadata", Some(keys))
        .await;
    let (status, device) = f
        .call(Method::POST, "/api/v1/me/tracking/simkl/device", None)
        .await;
    assert_eq!(status, StatusCode::OK, "{device}");
    let link = json!({ "code": device["user_code"] });
    assert_eq!(
        f.call(Method::PUT, "/api/v1/me/tracking/simkl", Some(link.clone()))
            .await
            .0,
        StatusCode::CONFLICT
    );
    f.stub.approved.store(true, Ordering::SeqCst);
    let (status, all) = f
        .call(Method::PUT, "/api/v1/me/tracking/simkl", Some(link))
        .await;
    assert_eq!(status, StatusCode::OK, "{all}");
    assert_eq!(all["linked"][0]["name"], "bo");
    let first = f.synced("simkl").await;
    assert!(first["last_error"].is_null(), "{first}");
    assert!(f.watched(f.heat).await && f.watched(f.pilot).await);
    assert!(!f.watched(f.paddington).await);
    assert_eq!(f.rating(f.heat).await, Some(6.0));
    assert_eq!(f.later().await, [f.paddington]);
}

#[tokio::test]
async fn letterboxd_diary_import_and_export() {
    let f = fixture().await;
    // An export's diary: one film here, one not.
    let diary = "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n\
        2024-02-01,Heat,1995,https://boxd.it/a,4.5,,,2024-01-31\n\
        2024-02-01,\"Elsewhere, Again\",2001,https://boxd.it/b,3,,,2024-01-30\n";
    let (status, done) = f
        .upload("/api/v1/me/tracking/letterboxd/import", diary)
        .await;
    assert_eq!(status, StatusCode::OK, "{done}");
    assert_eq!(done, json!({ "rows": 2, "added": 2, "missing": 1 }));
    assert!(f.watched(f.heat).await);
    assert_eq!(f.rating(f.heat).await, Some(9.0));
    let watchlist = "Date,Name,Year,Letterboxd URI\n2024-02-02,Paddington,2014,https://boxd.it/c\n";
    let (_, done) = f
        .upload(
            "/api/v1/me/tracking/letterboxd/import?watchlist=true",
            watchlist,
        )
        .await;
    assert_eq!(done["added"], 1);
    assert_eq!(f.later().await, [f.paddington]);
    let (status, _) = f
        .upload(
            "/api/v1/me/tracking/letterboxd/import",
            "not,a\nletterboxd,file\n",
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (status, csv) = f
        .call(Method::GET, "/api/v1/me/tracking/letterboxd/export", None)
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        csv,
        json!("Title,Year,tmdbID,imdbID,WatchedDate,Rating10\nHeat,1995,949,,2024-01-31,9\n")
    );

    // The diary, from the member's feed.
    let (status, _) = f
        .call(
            Method::PUT,
            "/api/v1/me/tracking/letterboxd",
            Some(json!({ "code": "nobody" })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, all) = f
        .call(
            Method::PUT,
            "/api/v1/me/tracking/letterboxd",
            Some(json!({ "code": "ana" })),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{all}");
    let link = f.synced("letterboxd").await;
    assert!(link["last_error"].is_null(), "{link}");
    assert!(f.watched(f.paddington).await);
    assert_eq!(f.rating(f.paddington).await, Some(7.0));
}
