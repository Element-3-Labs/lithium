//! Listening histories: linking ListenBrainz and Last.fm, plays sent once (and only finished
//! tracks), retries, loves, and importing past plays without sending them back.

use crate::common;

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::Router;
use axum::extract::{Form, Path, Query};
use axum::http::{HeaderMap, Method, StatusCode};
use axum::routing::{get, post};
use common::{call, setup_owner};
use lithium_server::metadata::ProviderUrls;
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};

/// What the stand-in services received.
#[derive(Default)]
struct Got {
    /// ListenBrainz submissions (their bodies).
    listens: Vec<Value>,
    /// Last.fm calls (their parameters).
    lastfm: Vec<HashMap<String, String>>,
}

#[derive(Clone, Default)]
struct Stub {
    got: Arc<Mutex<Got>>,
    /// ListenBrainz answers 503 while set.
    down: Arc<AtomicBool>,
    /// The Last.fm token was approved.
    approved: Arc<AtomicBool>,
}

impl Stub {
    fn singles(&self) -> Vec<Value> {
        let got = self.got.lock().unwrap();
        got.listens
            .iter()
            .filter(|b| b["listen_type"] == "single")
            .cloned()
            .collect()
    }

    fn lastfm(&self, method: &str) -> Vec<HashMap<String, String>> {
        let got = self.got.lock().unwrap();
        got.lastfm
            .iter()
            .filter(|p| p.get("method").map(String::as_str) == Some(method))
            .cloned()
            .collect()
    }
}

fn listen(at: i64, artist: &str, title: &str) -> Value {
    json!({ "listened_at": at, "track_metadata": { "artist_name": artist, "track_name": title } })
}

async fn stub() -> (String, Stub) {
    let stub = Stub::default();
    let (lb, lf, lfg) = (stub.clone(), stub.clone(), stub.clone());
    let lastfm = move |s: Stub, params: HashMap<String, String>| {
        let method = params.get("method").cloned().unwrap_or_default();
        s.got.lock().unwrap().lastfm.push(params);
        match method.as_str() {
            "auth.getToken" => json!({ "token": "tok" }),
            "auth.getSession" if s.approved.load(Ordering::SeqCst) => {
                json!({ "session": { "name": "lea", "key": "sk1" } })
            }
            "auth.getSession" => json!({ "error": 14, "message": "Unauthorized Token" }),
            "user.getRecentTracks" => json!({ "recenttracks": {
                "track": [
                    { "name": "Tagged", "artist": { "#text": "Bea" }, "date": { "uts": "1600000000" } },
                    { "name": "Elsewhere", "artist": { "#text": "Nobody" }, "date": { "uts": "1600000100" } }
                ],
                "@attr": { "totalPages": "1" }
            }}),
            "user.getLovedTracks" => json!({ "lovedtracks": {
                "track": { "name": "Tagged", "artist": { "name": "Bea" }, "date": { "uts": "1600000000" } },
                "@attr": { "totalPages": "1" }
            }}),
            _ => json!({}),
        }
    };
    let (lastfm_get, lastfm_post) = (lastfm, lastfm);
    let app = Router::new()
        .route(
            "/1/validate-token",
            get(|headers: HeaderMap| async move {
                if headers["authorization"] == "Token good" {
                    (
                        StatusCode::OK,
                        axum::Json(json!({ "valid": true, "user_name": "ana" })),
                    )
                } else {
                    (
                        StatusCode::UNAUTHORIZED,
                        axum::Json(json!({ "valid": false })),
                    )
                }
            }),
        )
        .route(
            "/1/submit-listens",
            post(move |axum::Json(body): axum::Json<Value>| async move {
                if lb.down.load(Ordering::SeqCst) {
                    return (
                        StatusCode::SERVICE_UNAVAILABLE,
                        axum::Json(json!({ "error": "busy" })),
                    );
                }
                lb.got.lock().unwrap().listens.push(body);
                (StatusCode::OK, axum::Json(json!({ "status": "ok" })))
            }),
        )
        .route(
            "/1/user/{name}/listens",
            get(
                |Path(name): Path<String>, Query(q): Query<HashMap<String, String>>| async move {
                    assert_eq!(name, "ana");
                    let listens = if q.contains_key("max_ts") {
                        vec![]
                    } else {
                        vec![
                            listen(1_700_000_300, "Bea", "Tagged"),
                            listen(1_700_000_200, "bea", "TAGGED!"),
                            listen(1_700_000_100, "Bea", "Tagged"),
                            listen(1_700_000_000, "Nobody", "Elsewhere"),
                        ]
                    };
                    axum::Json(json!({ "payload": { "listens": listens } }))
                },
            ),
        )
        .route(
            "/lastfm",
            get(move |Query(p): Query<HashMap<String, String>>| async move {
                axum::Json(lastfm_get(lfg, p))
            })
            .post(move |Form(p): Form<HashMap<String, String>>| async move {
                axum::Json(lastfm_post(lf, p))
            }),
        );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(axum::serve(listener, app).into_future());
    (base, stub)
}

struct Fixture {
    app: Router,
    state: AppState,
    owner: String,
    track: i64,
    movie: i64,
    stub: Stub,
    _data: tempfile::TempDir,
}

async fn insert(
    state: &AppState,
    library: i64,
    parent: Option<i64>,
    kind: &str,
    title: &str,
) -> i64 {
    sqlx::query_scalar(
        "INSERT INTO items (library_id, parent_id, kind, title, sort_title, match_key, metadata_status, added_at)
         VALUES (?, ?, ?, ?, ?, ?, 'matched', '2026-01-01T00:00:00Z') RETURNING id",
    )
    .bind(library)
    .bind(parent)
    .bind(kind)
    .bind(title)
    .bind(title)
    .bind(format!("{kind}:{title}"))
    .fetch_one(&state.db)
    .await
    .unwrap()
}

/// A server with a music library (Bea / Early / Tagged), a movie, and the stand-ins.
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
        listenbrainz_api: base.clone(),
        lrclib_api: offline.clone(),
        trakt_api: "http://127.0.0.1:9".into(),
        simkl_api: "http://127.0.0.1:9".into(),
        letterboxd: "http://127.0.0.1:9".into(),
        radio_browser: offline,
        sonic_model: "http://127.0.0.1:9".into(),
        hugging_face: "http://127.0.0.1:9".into(),
        lastfm_api: format!("{base}/lastfm"),
        lastfm_auth: "https://last.example/api/auth/".into(),
    };
    let data = tempfile::tempdir().unwrap();
    let state = AppState::open_with(data.path(), urls).await.unwrap();
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    // Made directly, so no scan removes the items made below.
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
    let music = library("music").await;
    let movies = library("movies").await;
    let artist = insert(&state, music, None, "artist", "Bea").await;
    let album = insert(&state, music, Some(artist), "album", "Early").await;
    let track = insert(&state, music, Some(album), "track", "Tagged").await;
    let movie = insert(&state, movies, None, "movie", "Paddington").await;
    Fixture {
        app,
        state,
        owner,
        track,
        movie,
        stub,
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
            serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        )
    }

    async fn progress(&self, item: i64, position: f64) {
        let uri = format!("/api/v1/items/{item}/progress");
        let (status, _) = self
            .call(
                Method::PUT,
                &uri,
                Some(json!({ "position": position, "duration": 200.0 })),
            )
            .await;
        assert_eq!(status, StatusCode::OK);
    }

    async fn sql(&self, query: &str) {
        sqlx::query(sqlx::AssertSqlSafe(query.to_owned()))
            .execute(&self.state.db)
            .await
            .unwrap();
    }

    async fn plays(&self) -> i64 {
        sqlx::query_scalar(
            "SELECT coalesce(max(play_count), 0) FROM user_item_state WHERE item_id = ?",
        )
        .bind(self.track)
        .fetch_one(&self.state.db)
        .await
        .unwrap()
    }

    /// The link of `kind` once its import is done.
    async fn imported(&self, kind: &str) -> Value {
        for _ in 0..100 {
            let (_, body) = self.call(Method::GET, "/api/v1/me/scrobblers", None).await;
            let link = body["linked"]
                .as_array()
                .unwrap()
                .iter()
                .find(|l| l["kind"] == kind)
                .cloned()
                .unwrap();
            if link["importing"] == false {
                return link;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        panic!("the import never finished");
    }
}

#[tokio::test]
async fn finished_tracks_go_to_listenbrainz_once_and_past_plays_come_back() {
    let f = fixture().await;
    let link = "/api/v1/me/scrobblers/listenbrainz";
    let (status, body) = f
        .call(Method::PUT, link, Some(json!({ "token": "bad" })))
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    let (status, body) = f
        .call(Method::PUT, link, Some(json!({ "token": " good " })))
        .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["linked"][0]["name"], "ana");
    assert!(!body.to_string().contains("good"), "the token came back");

    // Halfway, then to the end (reported twice), then a movie.
    f.progress(f.track, 100.0).await;
    lithium_server::scrobble::send_due(&f.state).await.unwrap();
    assert!(f.stub.singles().is_empty(), "a half play was sent");
    f.progress(f.track, 199.0).await;
    f.progress(f.track, 199.5).await;
    f.progress(f.movie, 199.0).await;
    lithium_server::scrobble::send_due(&f.state).await.unwrap();
    let singles = f.stub.singles();
    assert_eq!(singles.len(), 1, "{singles:?}");
    let metadata = &singles[0]["payload"][0]["track_metadata"];
    assert_eq!(metadata["artist_name"], "Bea");
    assert_eq!(metadata["track_name"], "Tagged");
    assert_eq!(metadata["release_name"], "Early");
    assert!(singles[0]["payload"][0]["listened_at"].as_i64().unwrap() > 0);

    // Played offline while ListenBrainz is down: kept, then sent once it answers.
    f.stub.down.store(true, Ordering::SeqCst);
    let uri = format!("/api/v1/items/{}/progress", f.track);
    let offline = json!({ "position": 200.0, "duration": 200.0, "played_at": "2026-02-01T10:00:00Z", "played_seconds": 200.0 });
    assert_eq!(
        f.call(Method::PUT, &uri, Some(offline)).await.0,
        StatusCode::OK
    );
    lithium_server::scrobble::send_due(&f.state).await.unwrap();
    let (_, body) = f.call(Method::GET, "/api/v1/me/scrobblers", None).await;
    assert!(
        body["linked"][0]["last_error"]
            .as_str()
            .unwrap()
            .contains("503"),
        "{body}"
    );
    f.stub.down.store(false, Ordering::SeqCst);
    f.sql("UPDATE scrobble_queue SET due_at = '2000-01-01T00:00:00Z'")
        .await;
    lithium_server::scrobble::send_due(&f.state).await.unwrap();
    lithium_server::scrobble::send_due(&f.state).await.unwrap();
    let singles = f.stub.singles();
    assert_eq!(singles.len(), 2);
    assert_eq!(singles[1]["payload"][0]["listened_at"], 1_769_940_000);
    let (_, body) = f.call(Method::GET, "/api/v1/me/scrobblers", None).await;
    assert_eq!(body["linked"][0]["last_error"], Value::Null);

    // Past plays: three of Tagged (names matched loosely), one not in the library; twice.
    let before = f.plays().await;
    let import = "/api/v1/me/scrobblers/listenbrainz/import";
    assert_eq!(
        f.call(Method::POST, import, None).await.0,
        StatusCode::ACCEPTED
    );
    let done = f.imported("listenbrainz").await;
    assert_eq!(
        (
            done["import_added"].as_i64(),
            done["import_missing"].as_i64()
        ),
        (Some(3), Some(1))
    );
    assert_eq!(f.plays().await, before + 3);
    assert_eq!(
        f.call(Method::POST, import, None).await.0,
        StatusCode::ACCEPTED
    );
    assert_eq!(f.imported("listenbrainz").await["import_added"], 0);
    assert_eq!(f.plays().await, before + 3);
    let queued: i64 = sqlx::query_scalar("SELECT count(*) FROM scrobble_queue")
        .fetch_one(&f.state.db)
        .await
        .unwrap();
    assert_eq!(queued, 0, "imported plays were queued to be sent");

    // Unlinked: plays aren't sent anymore.
    assert_eq!(
        f.call(Method::DELETE, link, None).await.0,
        StatusCode::NO_CONTENT
    );
    let offline =
        json!({ "position": 200.0, "duration": 200.0, "played_at": "2026-03-01T10:00:00Z" });
    f.call(Method::PUT, &uri, Some(offline)).await;
    lithium_server::scrobble::send_due(&f.state).await.unwrap();
    assert_eq!(f.stub.singles().len(), 2);
}

#[tokio::test]
async fn lastfm_is_approved_there_and_gets_plays_loves_and_history() {
    let f = fixture().await;
    let (_, body) = f.call(Method::GET, "/api/v1/me/scrobblers", None).await;
    assert_eq!(body["lastfm_available"], false);
    let approval = "/api/v1/me/scrobblers/lastfm/approval";
    assert_eq!(
        f.call(Method::POST, approval, None).await.0,
        StatusCode::CONFLICT
    );

    let keys = json!({ "lastfm_api_key": "key1", "lastfm_api_secret": "secret1" });
    let (status, body) = f
        .call(Method::PUT, "/api/v1/settings/metadata", Some(keys))
        .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["lastfm_api_key_set"], true);
    let (status, body) = f.call(Method::POST, approval, None).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["token"], "tok");
    assert_eq!(
        body["url"],
        "https://last.example/api/auth/?api_key=key1&token=tok"
    );

    let link = "/api/v1/me/scrobblers/lastfm";
    let (status, _) = f
        .call(Method::PUT, link, Some(json!({ "token": "tok" })))
        .await;
    assert_eq!(status, StatusCode::CONFLICT, "linked before approval");
    f.stub.approved.store(true, Ordering::SeqCst);
    let (status, body) = f
        .call(Method::PUT, link, Some(json!({ "token": "tok" })))
        .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["linked"][0]["name"], "lea");
    let session = &f.stub.lastfm("auth.getSession")[0];
    assert!(session.contains_key("api_sig"));

    // A finished play and a favorite, added then removed.
    f.progress(f.track, 199.0).await;
    let (_, favorites) = f
        .call(Method::GET, "/api/v1/playlists/builtin/favorites", None)
        .await;
    let items = format!("/api/v1/playlists/{}/items", favorites["id"]);
    let added = json!({ "item_ids": [f.track] });
    assert_eq!(
        f.call(Method::POST, &items, Some(added)).await.0,
        StatusCode::OK
    );
    let (_, favorites) = f
        .call(Method::GET, "/api/v1/playlists/builtin/favorites", None)
        .await;
    let entry = json!({ "entry_ids": [favorites["entries"][0]["entry_id"]] });
    assert_eq!(
        f.call(Method::DELETE, &items, Some(entry)).await.0,
        StatusCode::NO_CONTENT
    );
    lithium_server::scrobble::send_due(&f.state).await.unwrap();
    let scrobbles = f.stub.lastfm("track.scrobble");
    assert_eq!(scrobbles.len(), 1);
    assert_eq!(scrobbles[0]["artist"], "Bea");
    assert_eq!(scrobbles[0]["album"], "Early");
    assert_eq!(scrobbles[0]["sk"], "sk1");
    assert!(scrobbles[0].contains_key("api_sig") && scrobbles[0].contains_key("timestamp"));
    assert_eq!(f.stub.lastfm("track.love").len(), 1);
    assert_eq!(f.stub.lastfm("track.unlove").len(), 1);

    // History: one play matched, one missing; the loved track joins Favorites, unsent.
    let before = f.plays().await;
    let import = "/api/v1/me/scrobblers/lastfm/import";
    assert_eq!(
        f.call(Method::POST, import, None).await.0,
        StatusCode::ACCEPTED
    );
    let done = f.imported("lastfm").await;
    assert_eq!(
        (
            done["import_added"].as_i64(),
            done["import_missing"].as_i64()
        ),
        (Some(1), Some(1))
    );
    assert_eq!(f.plays().await, before + 1);
    let (_, favorites) = f
        .call(Method::GET, "/api/v1/playlists/builtin/favorites", None)
        .await;
    assert_eq!(favorites["entries"][0]["item_id"], f.track);
    lithium_server::scrobble::send_due(&f.state).await.unwrap();
    assert_eq!(
        f.stub.lastfm("track.love").len(),
        1,
        "an imported love was sent back"
    );
}
