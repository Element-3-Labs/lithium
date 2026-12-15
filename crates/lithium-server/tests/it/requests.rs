use crate::common;

use std::collections::HashMap;

use axum::Router;
use axum::extract::{Path, Query};
use axum::http::{Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use common::{call, create_library, create_user, setup_owner};
use lithium_server::metadata::{ProviderUrls, set_setting};
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};
use tempfile::TempDir;

fn movie(id: &str) -> Option<Value> {
    match id {
        "603" => Some(
            json!({ "id": 603, "title": "The Matrix", "release_date": "1999-03-31", "poster_path": "/m.jpg" }),
        ),
        "604" => Some(
            json!({ "id": 604, "title": "The Matrix Reloaded", "release_date": "2003-05-15", "poster_path": "/r.jpg" }),
        ),
        "605" => Some(
            json!({ "id": 605, "title": "The Matrix Revolutions", "release_date": "2003-11-05" }),
        ),
        _ => None,
    }
}

async fn tmdb_search(Query(q): Query<HashMap<String, String>>) -> Response {
    let results: Vec<Value> = if q.get("query").is_some_and(|q| q.contains("Matrix")) {
        ["603", "604", "605"]
            .iter()
            .filter_map(|id| movie(id))
            .collect()
    } else {
        vec![]
    };
    axum::Json(json!({ "results": results })).into_response()
}

async fn tmdb_movie(Path(id): Path<String>) -> Response {
    match movie(&id) {
        Some(m) => axum::Json(m).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

struct Fixture {
    app: Router,
    state: AppState,
    owner: String,
    movies: i64,
    _data: TempDir,
    _media: TempDir,
}

async fn fixture() -> Fixture {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let mock = Router::new()
        .route("/tmdb/search/movie", get(tmdb_search))
        .route("/tmdb/movie/{id}", get(tmdb_movie));
    tokio::spawn(axum::serve(listener, mock).into_future());
    let offline = "http://127.0.0.1:9".to_owned();
    let urls = ProviderUrls {
        tmdb_api: format!("{base}/tmdb"),
        tmdb_images: format!("{base}/img"),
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
    };
    let data = tempfile::tempdir().unwrap();
    let state = AppState::open_with(data.path(), urls).await.unwrap();
    set_setting(&state.db, "tmdb_api_key", Some("key"))
        .await
        .unwrap();
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let media = tempfile::tempdir().unwrap();
    let movies = create_library(&app, &owner, "movies", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(movies).await;
    Fixture {
        app,
        state,
        owner,
        movies,
        _data: data,
        _media: media,
    }
}

impl Fixture {
    async fn send(
        &self,
        token: &str,
        method: Method,
        uri: &str,
        body: Option<Value>,
    ) -> (StatusCode, Value) {
        let response = call(&self.app, method, uri, Some(token), body).await;
        let status = response.status();
        let text = common::text(response).await;
        (status, serde_json::from_str(&text).unwrap_or(Value::Null))
    }

    async fn ask(
        &self,
        token: &str,
        provider_id: &str,
        message: Option<&str>,
    ) -> (StatusCode, Value) {
        let body = json!({ "kind": "movie", "provider_id": provider_id, "message": message });
        let answer = self
            .send(token, Method::POST, "/api/v1/requests", Some(body))
            .await;
        self.state.monitor.wait_idle().await;
        answer
    }

    /// A person who may ask, as `permission` says (`none`, `allowed`, `auto`).
    async fn person(&self, name: &str, permission: &str) -> (i64, String) {
        let (id, token) = create_user(&self.app, &self.owner, name, "user").await;
        let uri = format!("/api/v1/users/{id}");
        let (status, user) = self
            .send(
                &self.owner,
                Method::PATCH,
                &uri,
                Some(json!({ "requests": permission })),
            )
            .await;
        assert_eq!(status, StatusCode::OK, "{user}");
        assert_eq!(user["requests"], permission);
        let access = json!({ "library_ids": [self.movies] });
        let uri = format!("/api/v1/users/{id}/libraries");
        assert_eq!(
            self.send(&self.owner, Method::PUT, &uri, Some(access))
                .await
                .0,
            StatusCode::OK
        );
        (id, token)
    }

    /// The movie as the scanner and metadata agent would have recorded it.
    async fn in_library(&self, tmdb: &str, title: &str) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at, external_ids)
             VALUES (?, 'movie', ?, ?, ?, '2026-01-01', json_object('tmdb', ?)) RETURNING id",
        )
        .bind(self.movies)
        .bind(title)
        .bind(title)
        .bind(title.to_lowercase())
        .bind(tmdb)
        .fetch_one(&self.state.db)
        .await
        .unwrap()
    }

    async fn wanted_count(&self) -> i64 {
        sqlx::query_scalar("SELECT count(*) FROM wanted")
            .fetch_one(&self.state.db)
            .await
            .unwrap()
    }
}

#[tokio::test]
async fn requests_wait_for_an_admin_who_accepts_or_refuses() {
    let f = fixture().await;
    let (_, sam) = f.person("sam", "allowed").await;

    let (status, found) = f
        .send(
            &sam,
            Method::GET,
            "/api/v1/requests/search?kind=movie&q=Matrix",
            None,
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{found}");
    assert_eq!(found.as_array().unwrap().len(), 3);
    assert_eq!(found[0]["request_id"], Value::Null);

    let (status, request) = f.ask(&sam, "603", Some("  For movie night  ")).await;
    assert_eq!(status, StatusCode::CREATED, "{request}");
    assert_eq!(request["state"], "pending");
    assert_eq!(request["title"], "The Matrix");
    assert_eq!(request["year"], 1999);
    assert_eq!(request["message"], "For movie night");
    assert_eq!(request["user_name"], "sam");
    assert_eq!(
        f.wanted_count().await,
        0,
        "nothing is wanted before an admin accepts"
    );
    assert_eq!(
        f.ask(&sam, "603", None).await.0,
        StatusCode::CONFLICT,
        "asked once"
    );
    let (_, found) = f
        .send(
            &sam,
            Method::GET,
            "/api/v1/requests/search?kind=movie&q=Matrix",
            None,
        )
        .await;
    assert_eq!(found[0]["request_id"], request["id"]);

    // Admins see everyone's; people only their own.
    let (_, all) = f
        .send(
            &f.owner,
            Method::GET,
            "/api/v1/requests?scope=all&status=pending",
            None,
        )
        .await;
    assert_eq!(all.as_array().unwrap().len(), 1);
    assert_eq!(
        f.send(&sam, Method::GET, "/api/v1/requests?scope=all", None)
            .await
            .0,
        StatusCode::FORBIDDEN
    );
    let (_, other) = f.person("kim", "allowed").await;
    let (_, mine) = f.send(&other, Method::GET, "/api/v1/requests", None).await;
    assert_eq!(mine, json!([]));
    let uri = format!("/api/v1/requests/{}", request["id"]);
    assert_eq!(
        f.send(&other, Method::DELETE, &uri, None).await.0,
        StatusCode::NOT_FOUND
    );
    let accept = format!("/api/v1/requests/{}/accept", request["id"]);
    assert_eq!(
        f.send(&sam, Method::POST, &accept, Some(json!({}))).await.0,
        StatusCode::FORBIDDEN
    );

    // Accepting with the defaults puts it on the wanted list, in the movies library.
    let (status, accepted) = f
        .send(&f.owner, Method::POST, &accept, Some(json!({})))
        .await;
    assert_eq!(status, StatusCode::OK, "{accepted}");
    assert_eq!(accepted["state"], "accepted");
    let (library,): (i64,) = sqlx::query_as("SELECT library_id FROM wanted WHERE id = ?")
        .bind(accepted["wanted_id"].as_i64().unwrap())
        .fetch_one(&f.state.db)
        .await
        .unwrap();
    assert_eq!(library, f.movies);
    assert_eq!(
        f.send(&f.owner, Method::POST, &accept, Some(json!({})))
            .await
            .0,
        StatusCode::CONFLICT
    );
    assert_eq!(
        f.send(&sam, Method::DELETE, &uri, None).await.0,
        StatusCode::CONFLICT,
        "decided requests stay"
    );

    // Refused, with a reason the requester reads.
    let (_, second) = f.ask(&sam, "604", None).await;
    let refuse = format!("/api/v1/requests/{}/refuse", second["id"]);
    let (status, refused) = f
        .send(
            &f.owner,
            Method::POST,
            &refuse,
            Some(json!({ "reason": "Not on this server, sorry." })),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{refused}");
    let (_, mine) = f.send(&sam, Method::GET, "/api/v1/requests", None).await;
    let states: Vec<(&str, &str)> = mine
        .as_array()
        .unwrap()
        .iter()
        .map(|r| (r["title"].as_str().unwrap(), r["state"].as_str().unwrap()))
        .collect();
    assert_eq!(
        states,
        [
            ("The Matrix Reloaded", "refused"),
            ("The Matrix", "accepted")
        ]
    );
    assert_eq!(mine[0]["reason"], "Not on this server, sorry.");

    // A pending one can be withdrawn.
    let (_, third) = f.ask(&sam, "605", None).await;
    let uri = format!("/api/v1/requests/{}", third["id"]);
    assert_eq!(
        f.send(&sam, Method::DELETE, &uri, None).await.0,
        StatusCode::NO_CONTENT
    );
}

#[tokio::test]
async fn permissions_and_what_is_already_here() {
    let f = fixture().await;
    let (_, no) = f.person("no", "none").await;
    assert_eq!(f.ask(&no, "603", None).await.0, StatusCode::FORBIDDEN);
    assert_eq!(
        f.send(
            &no,
            Method::GET,
            "/api/v1/requests/search?kind=movie&q=Matrix",
            None
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );

    // Auto: on the wanted list at once. An admin's too.
    let (_, auto) = f.person("auto", "auto").await;
    let (status, request) = f.ask(&auto, "603", None).await;
    assert_eq!(status, StatusCode::CREATED, "{request}");
    assert_eq!(request["state"], "accepted");
    assert!(request["wanted_id"].is_i64());
    let (_, request) = f.ask(&f.owner, "604", None).await;
    assert_eq!(request["state"], "accepted");
    assert_eq!(f.wanted_count().await, 2);

    // Already wanted: a request that waits for nobody.
    let (_, sam) = f.person("sam", "allowed").await;
    let (_, joined) = f.ask(&sam, "603", None).await;
    assert_eq!(joined["state"], "accepted");
    assert_eq!(f.wanted_count().await, 2);

    // Already here: nothing to ask for.
    let item = f.in_library("605", "The Matrix Revolutions").await;
    let (status, problem) = f.ask(&sam, "605", None).await;
    assert_eq!(status, StatusCode::CONFLICT, "{problem}");
    let (_, found) = f
        .send(
            &sam,
            Method::GET,
            "/api/v1/requests/search?kind=movie&q=Matrix",
            None,
        )
        .await;
    let revolutions = found
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["provider_id"] == "605")
        .unwrap();
    assert_eq!(revolutions["item_id"], item);
    let matrix = found
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["provider_id"] == "603")
        .unwrap();
    assert_eq!(matrix["wanted"], true);

    // Message limits.
    let long = "x".repeat(1001);
    assert_eq!(
        f.ask(&sam, "604", Some(&long)).await.0,
        StatusCode::BAD_REQUEST
    );
}

#[tokio::test]
async fn home_shows_what_became_available_until_dismissed() {
    let f = fixture().await;
    let (_, sam) = f.person("sam", "auto").await;
    let (_, request) = f.ask(&sam, "603", None).await;
    let (_, home) = f
        .send(&sam, Method::GET, "/api/v1/home?sections=available", None)
        .await;
    assert_eq!(home["available"], json!([]), "not here yet");

    let item = f.in_library("603", "The Matrix").await;
    let (_, mine) = f.send(&sam, Method::GET, "/api/v1/requests", None).await;
    assert_eq!(mine[0]["state"], "available");
    assert_eq!(mine[0]["item_id"], item);
    let (_, home) = f
        .send(&sam, Method::GET, "/api/v1/home?sections=available", None)
        .await;
    assert_eq!(home["available"][0]["request_id"], request["id"]);
    assert_eq!(home["available"][0]["item"]["id"], item);
    // Only the requester's.
    let (_, home) = f
        .send(
            &f.owner,
            Method::GET,
            "/api/v1/home?sections=available",
            None,
        )
        .await;
    assert_eq!(home["available"], json!([]));

    let seen = format!("/api/v1/requests/{}/seen", request["id"]);
    assert_eq!(
        f.send(&f.owner, Method::POST, &seen, None).await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        f.send(&sam, Method::POST, &seen, None).await.0,
        StatusCode::NO_CONTENT
    );
    let (_, home) = f
        .send(&sam, Method::GET, "/api/v1/home?sections=available", None)
        .await;
    assert_eq!(home["available"], json!([]));
}
