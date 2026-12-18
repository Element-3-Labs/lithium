use crate::common;

use std::path::Path;

use axum::Router;
use axum::http::{Method, StatusCode};
use common::{call, create_library, create_user, json, setup_owner};
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};
use sqlx::SqlitePool;

fn touch(root: &Path, files: &[&str]) {
    for file in files {
        let path = root.join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, b"x").unwrap();
    }
}

async fn id(db: &SqlitePool, sql: &str) -> i64 {
    sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .fetch_one(db)
        .await
        .unwrap()
}

async fn progress(app: &Router, token: &str, item: i64, position: f64) {
    let body = json!({ "position": position, "duration": 1000.0 });
    let uri = format!("/api/v1/items/{item}/progress");
    let response = call(app, Method::PUT, &uri, Some(token), Some(body)).await;
    assert_eq!(response.status(), StatusCode::OK);
}

async fn home(app: &Router, token: &str) -> Value {
    json(call(app, Method::GET, "/api/v1/home", Some(token), None).await).await
}

fn titles(row: &Value, field: &str) -> Vec<String> {
    row.as_array()
        .unwrap()
        .iter()
        .map(|t| t[field]["title"].as_str().unwrap().to_owned())
        .collect()
}

struct Setup {
    app: Router,
    state: AppState,
    owner: String,
    _media: tempfile::TempDir,
    _data: tempfile::TempDir,
}

async fn setup() -> Setup {
    let media = tempfile::tempdir().unwrap();
    let movies = media.path().join("movies");
    let shows = media.path().join("shows");
    touch(
        &movies,
        &[
            "Alpha (2001)/Alpha (2001).mkv",
            "Beta (1999)/Beta (1999).mkv",
        ],
    );
    touch(
        &shows,
        &[
            "Cartoon/Season 1/Cartoon - S01E01.mkv",
            "Cartoon/Season 1/Cartoon - S01E02.mkv",
            "Cartoon/Season 1/Cartoon - S01E03.mkv",
        ],
    );
    let (state, data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    for (kind, folder) in [("movies", &movies), ("shows", &shows)] {
        let library = create_library(&app, &owner, kind, folder).await;
        state
            .scanner
            .wait_idle(library["id"].as_i64().unwrap())
            .await;
    }
    Setup {
        app,
        state,
        owner,
        _media: media,
        _data: data,
    }
}

#[tokio::test]
async fn top_watched_ranks_by_viewers_and_respects_sharing() {
    let s = setup().await;
    let db = &s.state.db;
    let alpha = id(db, "SELECT id FROM items WHERE title = 'Alpha'").await;
    let episode = id(
        db,
        "SELECT id FROM items WHERE kind = 'episode' ORDER BY id LIMIT 1",
    )
    .await;
    let (_, sam) = create_user(&s.app, &s.owner, "sam", "admin").await;
    let (_, kim) = create_user(&s.app, &s.owner, "kim", "admin").await;

    // Cartoon: three viewers through an episode. Alpha: one viewer, twice. Beta: nobody.
    for token in [&s.owner, &sam, &kim] {
        progress(&s.app, token, episode, 10.0).await;
    }
    progress(&s.app, &s.owner, alpha, 10.0).await;
    sqlx::query("UPDATE plays SET updated_at = '2000-01-01T00:00:00Z'")
        .execute(db)
        .await
        .unwrap();
    progress(&s.app, &s.owner, alpha, 20.0).await;
    // Kim doesn't share what she watches.
    let body = json!({ "share_activity": false });
    let response = call(&s.app, Method::PATCH, "/api/v1/me", Some(&kim), Some(body)).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(json(response).await["share_activity"], false);

    let top = &home(&s.app, &sam).await["top"];
    assert_eq!(titles(top, "item"), ["Cartoon", "Alpha"]);
    assert_eq!(top[0]["viewers"], 3);
    let names: Vec<&str> = top[0]["badges"]
        .as_array()
        .unwrap()
        .iter()
        .map(|b| b["name"].as_str().unwrap())
        .collect();
    assert_eq!(names.len(), 2, "kim counts but has no badge: {names:?}");
    assert!(!names.contains(&"kim"));
    assert_eq!(top[1]["plays"], 2);
    assert!(!titles(top, "item").contains(&"Beta".to_owned()));

    // Someone without the shows library sees only the movie.
    let (lee_id, lee) = create_user(&s.app, &s.owner, "lee", "user").await;
    let movies = id(db, "SELECT id FROM libraries WHERE kind = 'movies'").await;
    let uri = format!("/api/v1/users/{lee_id}/libraries");
    let body = json!({ "library_ids": [movies] });
    call(&s.app, Method::PUT, &uri, Some(&s.owner), Some(body)).await;
    assert_eq!(titles(&home(&s.app, &lee).await["top"], "item"), ["Alpha"]);

    // Lee, a plain user, can load the photo on a badge, but not the photo of someone who
    // doesn't share what they watch.
    for token in [&s.owner, &kim] {
        assert_eq!(put_photo(&s.app, token).await, StatusCode::NO_CONTENT);
    }
    let badge = home(&s.app, &lee).await["top"][0]["badges"][0]["avatar_url"]
        .as_str()
        .expect("the owner's badge carries their photo")
        .to_owned();
    let status = |uri: String| {
        let app = s.app.clone();
        let lee = lee.clone();
        async move {
            call(&app, Method::GET, &uri, Some(&lee), None)
                .await
                .status()
        }
    };
    assert_eq!(status(badge).await, StatusCode::OK);
    let kim_photo =
        json(call(&s.app, Method::GET, "/api/v1/me", Some(&kim), None).await).await["avatar_url"]
            .as_str()
            .unwrap()
            .to_owned();
    assert_eq!(status(kim_photo).await, StatusCode::NOT_FOUND);
}

/// Uploads a small photo as the signed-in person.
async fn put_photo(app: &Router, token: &str) -> StatusCode {
    let mut png = Vec::new();
    image::DynamicImage::ImageRgb8(image::RgbImage::new(8, 8))
        .write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
        .unwrap();
    let request = axum::http::Request::builder()
        .method(Method::PUT)
        .uri("/api/v1/me/avatar")
        .header(axum::http::header::AUTHORIZATION, format!("Bearer {token}"))
        .header(axum::http::header::CONTENT_TYPE, "image/png")
        .body(axum::body::Body::from(png))
        .unwrap();
    tower::ServiceExt::oneshot(app.clone(), request)
        .await
        .unwrap()
        .status()
}

#[tokio::test]
async fn recent_next_and_rediscover() {
    let s = setup().await;
    let db = &s.state.db;
    // The show is old but got an episode yesterday; the movies are older.
    sqlx::query("UPDATE items SET added_at = '2020-01-01T00:00:00Z'")
        .execute(db)
        .await
        .unwrap();
    sqlx::query(
        "UPDATE items SET added_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 day')
         WHERE kind = 'episode' AND index_number = 3",
    )
    .execute(db)
    .await
    .unwrap();
    let recent = &home(&s.app, &s.owner).await["recent"];
    assert_eq!(recent[0]["item"]["title"], "Cartoon");
    assert_eq!(recent[0]["new_episodes"], 1);
    assert_eq!(recent.as_array().unwrap().len(), 3);

    // Library shelves newest first.
    let shows = id(db, "SELECT id FROM libraries WHERE kind = 'movies'").await;
    sqlx::query("UPDATE items SET added_at = '2021-01-01T00:00:00Z' WHERE title = 'Beta'")
        .execute(db)
        .await
        .unwrap();
    let uri = format!("/api/v1/libraries/{shows}/items?sort=added");
    let page = json(call(&s.app, Method::GET, &uri, Some(&s.owner), None).await).await;
    assert_eq!(page["items"][0]["title"], "Beta");

    // Watched E01 and E02: next is E03; once E03 is started it leaves the row.
    let episode =
        |n: i64| format!("SELECT id FROM items WHERE kind = 'episode' AND index_number = {n}");
    for n in [1, 2] {
        progress(&s.app, &s.owner, id(db, &episode(n)).await, 990.0).await;
    }
    let next = &home(&s.app, &s.owner).await["next"];
    assert_eq!(next[0]["show"]["title"], "Cartoon");
    assert_eq!(next[0]["episode"]["index_number"], 3);
    assert_eq!(next[0]["season"], 1);
    progress(&s.app, &s.owner, id(db, &episode(3)).await, 150.0).await;
    assert_eq!(home(&s.app, &s.owner).await["next"], json!([]));

    // Rediscover: well-rated and never started.
    sqlx::query(
        "UPDATE items SET scores = '[{\"source\":\"tmdb\",\"value\":8.1,\"max\":10}]'
         WHERE title IN ('Alpha', 'Beta', 'Cartoon')",
    )
    .execute(db)
    .await
    .unwrap();
    sqlx::query("UPDATE items SET scores = '[{\"source\":\"tmdb\",\"value\":5,\"max\":10}]' WHERE title = 'Beta'")
        .execute(db)
        .await
        .unwrap();
    let first = home(&s.app, &s.owner).await["rediscover"].clone();
    // Beta is rated too low, Cartoon was started.
    assert_eq!(titles_of(&first), ["Alpha"]);
    assert_eq!(
        home(&s.app, &s.owner).await["rediscover"],
        first,
        "stable within a day"
    );

    // Only the rows asked for.
    let only = json(
        call(
            &s.app,
            Method::GET,
            "/api/v1/home?sections=recent",
            Some(&s.owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(only["next"], json!([]));
    assert!(!only["recent"].as_array().unwrap().is_empty());

    // At most `limit` titles per row.
    let one = json(
        call(
            &s.app,
            Method::GET,
            "/api/v1/home?sections=recent&limit=1",
            Some(&s.owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(one["recent"].as_array().unwrap().len(), 1);

    // Pages continue each other: `offset` skips the titles already shown.
    let page = |offset: i64| {
        let app = s.app.clone();
        let owner = s.owner.clone();
        async move {
            let uri = format!("/api/v1/home?sections=recent&limit=2&offset={offset}");
            let row = json(call(&app, Method::GET, &uri, Some(&owner), None).await).await;
            titles(&row["recent"], "item")
        }
    };
    let all = titles(&home(&s.app, &s.owner).await["recent"], "item");
    let (first, second) = (page(0).await, page(2).await);
    assert_eq!([first, second].concat(), all);
    assert!(page(3).await.is_empty());
    for bad in ["901", "abc"] {
        let uri = format!("/api/v1/home?offset={bad}");
        let response = call(&s.app, Method::GET, &uri, Some(&s.owner), None).await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST, "offset={bad}");
    }

    // `kinds` keeps only those kinds; an unknown one is refused.
    let kinds_of = |kinds: &'static str| {
        let app = s.app.clone();
        let owner = s.owner.clone();
        async move {
            let uri = format!("/api/v1/home?sections=recent&recent_kinds={kinds}");
            let row = json(call(&app, Method::GET, &uri, Some(&owner), None).await).await;
            row["recent"]
                .as_array()
                .unwrap()
                .iter()
                .map(|r| r["item"]["kind"].as_str().unwrap().to_owned())
                .collect::<Vec<_>>()
        }
    };
    assert_eq!(kinds_of("show").await, ["show"]);
    let movies = kinds_of("movie,music").await;
    assert!(
        !movies.is_empty() && movies.iter().all(|k| k == "movie"),
        "{movies:?}"
    );
    let response = call(
        &s.app,
        Method::GET,
        "/api/v1/home?top_kinds=games",
        Some(&s.owner),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);

    // A streaming library's titles stay out of the rows of your own media.
    sqlx::query("UPDATE libraries SET source = 'indexers' WHERE id = (SELECT library_id FROM items WHERE title = 'Cartoon')")
        .execute(db)
        .await
        .unwrap();
    let recent = titles(&home(&s.app, &s.owner).await["recent"], "item");
    assert!(!recent.contains(&"Cartoon".to_owned()), "{recent:?}");
}

fn titles_of(row: &Value) -> Vec<String> {
    row.as_array()
        .unwrap()
        .iter()
        .map(|t| t["title"].as_str().unwrap().to_owned())
        .collect()
}

#[tokio::test]
async fn top_listened_counts_tracks_for_their_album_apart_from_top_watched() {
    let media = tempfile::tempdir().unwrap();
    touch(
        media.path(),
        &[
            "Daft Punk/Discovery/01 - One More Time.mp3",
            "Daft Punk/Discovery/02 - Aerodynamic.mp3",
        ],
    );
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let library = create_library(&app, &owner, "music", media.path()).await;
    state
        .scanner
        .wait_idle(library["id"].as_i64().unwrap())
        .await;
    let tracks: Vec<i64> = sqlx::query_scalar("SELECT id FROM items WHERE kind = 'track'")
        .fetch_all(&state.db)
        .await
        .unwrap();
    assert_eq!(tracks.len(), 2);
    for track in tracks {
        progress(&app, &owner, track, 10.0).await;
    }

    let home = home(&app, &owner).await;
    assert_eq!(titles(&home["listened"], "item"), ["Discovery"]);
    assert_eq!(home["listened"][0]["plays"], 2);
    assert_eq!(home["listened"][0]["badges"].as_array().unwrap().len(), 1);
    // Music is no longer in Top watched, even when asked for.
    assert_eq!(home["top"], json!([]));
    let uri = "/api/v1/home?top_kinds=movie,show,music";
    let asked = json(call(&app, Method::GET, uri, Some(&owner), None).await).await;
    assert_eq!(asked["top"], json!([]));
}
