use crate::common;

use axum::Router;
use axum::body::Body;
use axum::http::{Method, Request, StatusCode, header};
use common::{call, create_user, json, setup_owner};
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};
use tempfile::TempDir;
use tower::ServiceExt;

struct Fixture {
    state: AppState,
    app: Router,
    token: String,
    media: TempDir,
    _data: TempDir,
}

async fn fixture() -> Fixture {
    let (state, data) = common::state().await;
    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;
    Fixture {
        state,
        app,
        token,
        media: tempfile::tempdir().unwrap(),
        _data: data,
    }
}

impl Fixture {
    async fn library(&self, kind: &str) -> i64 {
        let body = json!({ "name": kind, "kind": kind, "folders": [self.media.path()] });
        let response = call(
            &self.app,
            Method::POST,
            "/api/v1/libraries",
            Some(&self.token),
            Some(body),
        )
        .await;
        let id = json(response).await["id"].as_i64().unwrap();
        self.state.scanner.wait_idle(id).await;
        id
    }

    fn write(&self, rel: &str, bytes: &[u8]) {
        let path = self.media.path().join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, bytes).unwrap();
    }

    async fn get_as(&self, token: &str, uri: &str) -> Value {
        json(call(&self.app, Method::GET, uri, Some(token), None).await).await
    }

    async fn top(&self, library: i64) -> Vec<Value> {
        self.get_as(&self.token, &format!("/api/v1/libraries/{library}/items"))
            .await["items"]
            .as_array()
            .unwrap()
            .clone()
    }

    async fn first_file(&self, item: &Value) -> i64 {
        self.get_as(&self.token, &format!("/api/v1/items/{}", item["id"]))
            .await["files"][0]["id"]
            .as_i64()
            .unwrap()
    }

    async fn raw(
        &self,
        method: Method,
        uri: &str,
        headers: &[(header::HeaderName, &str)],
    ) -> axum::response::Response {
        let mut request = Request::builder()
            .method(method)
            .uri(uri)
            .header(header::AUTHORIZATION, format!("Bearer {}", self.token));
        for (name, value) in headers {
            request = request.header(name, *value);
        }
        self.app
            .clone()
            .oneshot(request.body(Body::empty()).unwrap())
            .await
            .unwrap()
    }
}

#[tokio::test]
async fn streams_with_ranges() {
    let f = fixture().await;
    let bytes: Vec<u8> = (0..5000u32).map(|i| (i % 251) as u8).collect();
    f.write("Up (2009).mkv", &bytes);
    let library = f.library("movies").await;
    let file = f.first_file(&f.top(library).await[0]).await;
    let uri = format!("/api/v1/files/{file}/stream");

    let full = f.raw(Method::GET, &uri, &[]).await;
    assert_eq!(full.status(), StatusCode::OK);
    assert_eq!(full.headers()[header::CONTENT_TYPE], "video/x-matroska");
    assert_eq!(full.headers()[header::ACCEPT_RANGES], "bytes");
    assert!(full.headers().contains_key(header::LAST_MODIFIED));
    assert_eq!(common::text_bytes(full).await, bytes);

    let part = f
        .raw(Method::GET, &uri, &[(header::RANGE, "bytes=1000-1999")])
        .await;
    assert_eq!(part.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(
        part.headers()[header::CONTENT_RANGE],
        "bytes 1000-1999/5000"
    );
    assert_eq!(common::text_bytes(part).await, bytes[1000..2000]);

    let bad = f
        .raw(Method::GET, &uri, &[(header::RANGE, "bytes=9000-9999")])
        .await;
    assert_eq!(bad.status(), StatusCode::RANGE_NOT_SATISFIABLE);

    let head = f.raw(Method::HEAD, &uri, &[]).await;
    assert_eq!(head.status(), StatusCode::OK);
    assert_eq!(head.headers()[header::CONTENT_LENGTH], "5000");
    assert!(common::text_bytes(head).await.is_empty());
}

#[tokio::test]
async fn hidden_and_deleted_files_are_not_found() {
    let f = fixture().await;
    f.write("Up (2009).mkv", b"data");
    f.write("Heat (1995).mkv", b"data");
    let library = f.library("movies").await;
    let movies = f.top(library).await;
    let file = f.first_file(&movies[0]).await;
    let uri = format!("/api/v1/files/{file}/stream");

    let (_, kid) = create_user(&f.app, &f.token, "kid", "user").await;
    assert_eq!(
        call(&f.app, Method::GET, &uri, Some(&kid), None)
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        f.raw(Method::GET, "/api/v1/files/99999/stream", &[])
            .await
            .status(),
        StatusCode::NOT_FOUND
    );

    std::fs::remove_file(f.media.path().join("Heat (1995).mkv")).unwrap();
    assert_eq!(
        f.raw(Method::GET, &uri, &[]).await.status(),
        StatusCode::NOT_FOUND
    );
    f.state.scanner.wait_idle(library).await;
    assert_eq!(
        f.top(library).await.len(),
        1,
        "the missing file triggered a rescan"
    );
}

#[tokio::test]
async fn media_info_is_probed_once() {
    let f = fixture().await;
    if !common::sample_video(&f.media.path().join("Test Pattern (2020).mp4")) {
        return;
    }
    f.write("Broken (2020).mkv", b"not a video at all");
    let library = f.library("movies").await;
    let movies = f.top(library).await;
    let broken = movies.iter().find(|m| m["title"] == "Broken").unwrap();
    let sample = movies
        .iter()
        .find(|m| m["title"] == "Test Pattern")
        .unwrap();

    let uri = format!("/api/v1/files/{}/info", f.first_file(sample).await);
    let info = f.get_as(&f.token, &uri).await;
    assert_eq!(info["container"], "mp4");
    assert_eq!(info["video"][0]["codec"], "h264");
    assert_eq!(info["video"][0]["width"], 320);
    assert_eq!(info["video"][0]["height"], 240);
    assert_eq!(info["audio"][0]["codec"], "aac");
    assert!((info["duration"].as_f64().unwrap() - 2.0).abs() < 0.2);

    // Cached: a broken ffprobe path no longer matters for this file.
    let mut offline = f.state.clone();
    offline.ffprobe = "/nonexistent/ffprobe".into();
    let app = build_router(offline, None);
    assert_eq!(
        json(call(&app, Method::GET, &uri, Some(&f.token), None).await).await,
        info
    );

    let broken_uri = format!("/api/v1/files/{}/info", f.first_file(broken).await);
    let response = call(&app, Method::GET, &broken_uri, Some(&f.token), None).await;
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    let response = call(&f.app, Method::GET, &broken_uri, Some(&f.token), None).await;
    assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn progress_is_per_user_and_finishing_marks_watched() {
    let f = fixture().await;
    f.write("Up (2009).mkv", b"x");
    let library = f.library("movies").await;
    let movie = &f.top(library).await[0];
    let uri = format!("/api/v1/items/{}/progress", movie["id"]);
    let (kid_id, kid) = create_user(&f.app, &f.token, "kid", "user").await;
    let access = format!("/api/v1/libraries/{library}/access");
    call(
        &f.app,
        Method::PUT,
        &access,
        Some(&f.token),
        Some(json!({ "user_ids": [kid_id] })),
    )
    .await;

    let item = json(
        call(
            &f.app,
            Method::PUT,
            &uri,
            Some(&f.token),
            Some(json!({ "position": 1200, "duration": 6000 })),
        )
        .await,
    )
    .await;
    assert_eq!(item["position"], 1200.0);
    assert_eq!(item["duration"], 6000.0, "{item}");
    assert_eq!(item["watched"], false);
    assert!(item["last_played_at"].is_string());
    let kid_view = f
        .get_as(&kid, &format!("/api/v1/items/{}", movie["id"]))
        .await;
    assert_eq!(kid_view["position"], 0.0, "progress is per user");

    let done = json(
        call(
            &f.app,
            Method::PUT,
            &uri,
            Some(&f.token),
            Some(json!({ "position": 5700, "duration": 6000 })),
        )
        .await,
    )
    .await;
    assert_eq!(
        (
            done["watched"].as_bool(),
            done["position"].as_f64(),
            done["play_count"].as_i64()
        ),
        (Some(true), Some(0.0), Some(1))
    );

    for bad in [
        json!({ "position": -1, "duration": 10 }),
        json!({ "position": 1, "duration": 0 }),
    ] {
        let response = call(&f.app, Method::PUT, &uri, Some(&f.token), Some(bad)).await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    }
}

#[tokio::test]
async fn watched_applies_to_children_and_counts_unwatched() {
    let f = fixture().await;
    for ep in 1..=3 {
        f.write(&format!("Lost/Season 1/Lost S01E0{ep}.mkv"), b"x");
    }
    f.write("Lost/Season 2/Lost S02E01.mkv", b"x");
    let library = f.library("shows").await;
    let show = &f.top(library).await[0];
    assert_eq!(show["unwatched_count"], 4);
    let seasons = f
        .get_as(&f.token, &format!("/api/v1/items/{}/children", show["id"]))
        .await;
    let season1 = &seasons[0];

    let marked = json(
        call(
            &f.app,
            Method::PUT,
            &format!("/api/v1/items/{}/watched", season1["id"]),
            Some(&f.token),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(marked["unwatched_count"], 0);
    let episodes = f
        .get_as(
            &f.token,
            &format!("/api/v1/items/{}/children", season1["id"]),
        )
        .await;
    assert!(
        episodes
            .as_array()
            .unwrap()
            .iter()
            .all(|e| e["watched"] == true)
    );
    assert_eq!(f.top(library).await[0]["unwatched_count"], 1);

    let episode = &episodes[0];
    let progress = format!("/api/v1/items/{}/progress", show["id"]);
    let response = call(
        &f.app,
        Method::PUT,
        &progress,
        Some(&f.token),
        Some(json!({ "position": 1, "duration": 10 })),
    )
    .await;
    assert_eq!(
        response.status(),
        StatusCode::BAD_REQUEST,
        "shows have no progress"
    );

    let unmarked = call(
        &f.app,
        Method::DELETE,
        &format!("/api/v1/items/{}/watched", episode["id"]),
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(json(unmarked).await["watched"], false);
    assert_eq!(f.top(library).await[0]["unwatched_count"], 2);

    // A show or season is watched once all its episodes are, however they were marked (Plex
    // marks episodes only).
    let mark = |id: &Value| {
        let (app, token, id) = (f.app.clone(), f.token.clone(), id.clone());
        async move {
            call(
                &app,
                Method::PUT,
                &format!("/api/v1/items/{id}/watched"),
                Some(&token),
                None,
            )
            .await;
        }
    };
    mark(&episode["id"]).await;
    let season2 = f
        .get_as(
            &f.token,
            &format!("/api/v1/items/{}/children", seasons[1]["id"]),
        )
        .await;
    assert_eq!(f.top(library).await[0]["watched"], false);
    let season1_now = f
        .get_as(&f.token, &format!("/api/v1/items/{}", season1["id"]))
        .await;
    assert_eq!(season1_now["watched"], true);
    mark(&season2[0]["id"]).await;
    assert_eq!(f.top(library).await[0]["watched"], true);
}

async fn report(f: &Fixture, item: &Value, position: f64) {
    let uri = format!("/api/v1/items/{}/progress", item["id"]);
    let body = json!({ "position": position, "duration": 6000.0 });
    assert_eq!(
        call(&f.app, Method::PUT, &uri, Some(&f.token), Some(body))
            .await
            .status(),
        StatusCode::OK
    );
}

#[tokio::test]
async fn continue_watching_lists_started_items() {
    let f = fixture().await;
    for movie in ["Up (2009)", "Heat (1995)", "Alien (1979)"] {
        f.write(&format!("{movie}.mkv"), b"x");
    }
    let library = f.library("movies").await;
    let movies = f.top(library).await;
    report(&f, &movies[0], 1800.0).await; // Alien
    tokio::time::sleep(std::time::Duration::from_millis(1100)).await;
    report(&f, &movies[1], 2400.0).await; // Heat, more recent
    report(&f, &movies[2], 5700.0).await; // Up, finished

    let list = f.get_as(&f.token, "/api/v1/me/continue").await;
    let titles: Vec<&str> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["title"].as_str().unwrap())
        .collect();
    assert_eq!(titles, ["Heat", "Alien"]);

    let (_, kid) = create_user(&f.app, &f.token, "kid", "user").await;
    assert_eq!(f.get_as(&kid, "/api/v1/me/continue").await, json!([]));
}

#[tokio::test]
async fn continue_watching_lists_a_show_by_its_next_episode() {
    let f = fixture().await;
    for ep in 1..=4 {
        f.write(&format!("Lost/Season 1/Lost S01E0{ep}.mkv"), b"x");
    }
    f.library("shows").await;
    let episodes: Vec<(i64,)> =
        sqlx::query_as("SELECT id FROM items WHERE kind = 'episode' ORDER BY index_number")
            .fetch_all(&f.state.db)
            .await
            .unwrap();
    let episode = |n: usize| json!({ "id": episodes[n].0 });
    // E01 to E03 watched to their end: the show is listed, with E04 next.
    for n in 0..3 {
        report(&f, &episode(n), 5700.0).await;
    }
    let list = f.get_as(&f.token, "/api/v1/me/continue").await;
    assert_eq!(list.as_array().unwrap().len(), 1, "{list}");
    assert_eq!(
        (list[0]["kind"].as_str(), list[0]["title"].as_str()),
        (Some("show"), Some("Lost"))
    );
    assert_eq!(list[0]["up_next"]["season"], 1);
    assert_eq!(list[0]["up_next"]["episode"], 4);
    assert!(list[0]["up_next"]["title"].is_string());

    // E04 started: the episode is listed, not the show as well.
    report(&f, &episode(3), 1800.0).await;
    let list = f.get_as(&f.token, "/api/v1/me/continue").await;
    let kinds: Vec<&str> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["kind"].as_str().unwrap())
        .collect();
    assert_eq!(kinds, ["episode"]);
    assert!(list[0].get("up_next").is_none());

    // Someone without the library sees neither.
    let (_, kid) = create_user(&f.app, &f.token, "kid", "user").await;
    assert_eq!(f.get_as(&kid, "/api/v1/me/continue").await, json!([]));
}

#[tokio::test]
async fn a_look_leaves_no_resume_and_the_credits_mark_it_watched() {
    let f = fixture().await;
    for movie in ["Heat (1995)", "Alien (1979)"] {
        f.write(&format!("{movie}.mkv"), b"x");
    }
    let library = f.library("movies").await;
    let movies = f.top(library).await;
    let (alien, heat) = (&movies[0], &movies[1]);
    let send = async |item: &Value, body: Value| {
        let uri = format!("/api/v1/items/{}/progress", item["id"]);
        let response = call(&f.app, Method::PUT, &uri, Some(&f.token), Some(body)).await;
        assert_eq!(response.status(), StatusCode::OK);
        json(response).await
    };
    let at = async |item: &Value, position: f64| {
        send(item, json!({ "position": position, "duration": 6000.0 })).await
    };
    let plays = async |item: &Value| -> i64 {
        sqlx::query_scalar("SELECT count(*) FROM plays WHERE item_id = ?")
            .bind(item["id"].as_i64())
            .fetch_one(&f.state.db)
            .await
            .unwrap()
    };

    // 10 seconds, then 100 (under 5% of 100 minutes): it starts over, but was played.
    assert_eq!(at(heat, 10.0).await["position"], 0.0);
    assert_eq!(at(heat, 100.0).await["position"], 0.0);
    assert_eq!(plays(heat).await, 1);
    assert_eq!(f.get_as(&f.token, "/api/v1/me/continue").await, json!([]));
    // Past 5 minutes it resumes.
    assert_eq!(at(heat, 400.0).await["position"], 400.0);
    assert_eq!(
        f.get_as(&f.token, "/api/v1/me/continue").await[0]["title"],
        "Heat"
    );
    // A short film resumes from 2 minutes.
    let short = send(heat, json!({ "position": 130.0, "duration": 1200.0 })).await;
    assert_eq!(short["position"], 130.0);

    // Its credits start at 5400: stopping as they roll marks it watched.
    let credits = "UPDATE media_files SET credits_start = ? WHERE item_id = ?";
    for (start, item) in [(5400.0, heat), (1000.0, alien)] {
        sqlx::query(credits)
            .bind(start)
            .bind(item["id"].as_i64())
            .execute(&f.state.db)
            .await
            .unwrap();
    }
    let watched = at(heat, 5450.0).await;
    assert_eq!(
        (watched["watched"].as_bool(), watched["position"].as_f64()),
        (Some(true), Some(0.0))
    );
    // Credits found at a sixth of the film are a misdetection: 90% still applies.
    assert_eq!(at(alien, 1100.0).await["watched"], false);
    assert_eq!(at(alien, 5450.0).await["watched"], true);

    // Played offline: the same rules.
    sqlx::query("DELETE FROM user_item_state")
        .execute(&f.state.db)
        .await
        .unwrap();
    let offline = |position: f64| json!({ "position": position, "duration": 6000.0, "played_at": "2026-01-01T10:00:00Z", "played_seconds": position });
    assert_eq!(send(alien, offline(60.0)).await["position"], 0.0);
    assert_eq!(send(alien, offline(600.0)).await["position"], 600.0);
    assert_eq!(send(heat, offline(5450.0)).await["watched"], true);
}

#[tokio::test]
async fn episodes_carry_their_show_for_rows() {
    let f = fixture().await;
    f.write("Severance/Season 2/Severance - S02E03.mkv", b"x");
    f.library("shows").await;
    let (episode, season, show): (i64, i64, i64) = sqlx::query_as(
        "SELECT e.id, s.id, s.parent_id FROM items e JOIN items s ON s.id = e.parent_id WHERE e.kind = 'episode'",
    )
    .fetch_one(&f.state.db)
    .await
    .unwrap();
    let item = async |id: i64| f.get_as(&f.token, &format!("/api/v1/items/{id}")).await;

    // No pictures yet: the show's name and the season, no poster to show.
    let got = item(episode).await;
    assert_eq!(
        (got["show_title"].as_str(), got["season_number"].as_i64()),
        (Some("Severance"), Some(2))
    );
    assert!(got["show_poster_url"].is_null(), "{got}");

    // The show's poster, for the episode and for its season without one.
    sqlx::query("UPDATE items SET poster_remote = 'https://img.example/show.jpg' WHERE id = ?")
        .bind(show)
        .execute(&f.state.db)
        .await
        .unwrap();
    let shows = format!("/api/v1/items/{show}/images/poster");
    assert!(
        item(episode).await["show_poster_url"]
            .as_str()
            .unwrap()
            .starts_with(&shows)
    );
    assert!(
        item(season).await["poster_url"]
            .as_str()
            .unwrap()
            .starts_with(&shows)
    );

    // The season's own poster first.
    sqlx::query("UPDATE items SET poster_remote = 'https://img.example/season.jpg' WHERE id = ?")
        .bind(season)
        .execute(&f.state.db)
        .await
        .unwrap();
    let seasons = format!("/api/v1/items/{season}/images/poster");
    assert!(
        item(episode).await["show_poster_url"]
            .as_str()
            .unwrap()
            .starts_with(&seasons)
    );
    // Movies and the rest have no show.
    assert!(item(show).await["show_title"].is_null());
}
