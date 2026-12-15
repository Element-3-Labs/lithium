use crate::common;

use axum::Router;
use axum::http::{Method, StatusCode};
use common::{call, create_library, create_user, json, setup_owner};
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};
use tempfile::TempDir;

struct Home {
    state: AppState,
    app: Router,
    owner: String,
    kid_id: i64,
    kid: String,
    movies: i64,
    shows: i64,
    music: i64,
    _media: Vec<TempDir>,
    _data: TempDir,
}

fn touch(dir: &TempDir, files: &[&str]) {
    for file in files {
        let path = dir.path().join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, "").unwrap();
    }
}

async fn rate(state: &AppState, title: &str, age: Option<i64>) {
    sqlx::query("UPDATE items SET min_age = ? WHERE title = ?")
        .bind(age)
        .bind(title)
        .execute(&state.db)
        .await
        .unwrap();
}

/// Movies rated 8 and 13 plus an unrated one, a show rated 7, music; a kid limited to 12.
async fn home() -> Home {
    let (state, data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (m, s, mu) = (
        tempfile::tempdir().unwrap(),
        tempfile::tempdir().unwrap(),
        tempfile::tempdir().unwrap(),
    );
    touch(
        &m,
        &[
            "Kids Movie (2001).mkv",
            "Teen Movie (2002).mkv",
            "Unrated Movie (2003).mkv",
        ],
    );
    touch(&s, &["Cartoon/Season 1/Cartoon - S01E01.mkv"]);
    touch(&mu, &["Band/Album/01 - Song.mp3"]);
    let mut ids = Vec::new();
    for (kind, dir) in [("movies", &m), ("shows", &s), ("music", &mu)] {
        let id = create_library(&app, &owner, kind, dir.path()).await["id"]
            .as_i64()
            .unwrap();
        state.scanner.wait_idle(id).await;
        ids.push(id);
    }
    rate(&state, "Kids Movie", Some(8)).await;
    rate(&state, "Teen Movie", Some(13)).await;
    rate(&state, "Cartoon", Some(7)).await;

    let (kid_id, kid) = create_user(&app, &owner, "kid", "user").await;
    let uri = format!("/api/v1/users/{kid_id}");
    let response = call(
        &app,
        Method::PATCH,
        &uri,
        Some(&owner),
        Some(json!({ "max_age": 12 })),
    )
    .await;
    assert_eq!(json(response).await["max_age"], 12);
    let access = format!("/api/v1/users/{kid_id}/libraries");
    call(
        &app,
        Method::PUT,
        &access,
        Some(&owner),
        Some(json!({ "library_ids": ids })),
    )
    .await;
    Home {
        state,
        app,
        owner,
        kid_id,
        kid,
        movies: ids[0],
        shows: ids[1],
        music: ids[2],
        _media: vec![m, s, mu],
        _data: data,
    }
}

impl Home {
    async fn get(&self, token: &str, uri: &str) -> (StatusCode, Value) {
        let response = call(&self.app, Method::GET, uri, Some(token), None).await;
        let status = response.status();
        let body = if status.is_success() {
            json(response).await
        } else {
            Value::Null
        };
        (status, body)
    }

    async fn titles(&self, token: &str, library: i64) -> Vec<String> {
        let (_, page) = self
            .get(token, &format!("/api/v1/libraries/{library}/items"))
            .await;
        page["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|i| i["title"].as_str().unwrap().to_owned())
            .collect()
    }

    async fn item_id(&self, title: &str) -> i64 {
        sqlx::query_scalar("SELECT id FROM items WHERE title = ?")
            .bind(title)
            .fetch_one(&self.state.db)
            .await
            .unwrap()
    }
}

#[tokio::test]
async fn kids_see_only_what_suits_their_age() {
    let h = home().await;
    assert_eq!(
        h.titles(&h.owner, h.movies).await.len(),
        3,
        "no limit for the owner"
    );
    assert_eq!(
        h.titles(&h.kid, h.movies).await,
        ["Kids Movie"],
        "unrated and older are hidden"
    );
    assert_eq!(h.titles(&h.kid, h.shows).await, ["Cartoon"]);
    assert_eq!(
        h.titles(&h.kid, h.music).await,
        ["Band"],
        "music follows library access only"
    );

    let libraries = h.get(&h.kid, "/api/v1/libraries").await.1;
    let movies = libraries
        .as_array()
        .unwrap()
        .iter()
        .find(|l| l["id"] == h.movies)
        .unwrap();
    assert_eq!(movies["stats"]["item_count"], 1);
    let samples: Vec<_> = movies["stats"]["samples"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["title"].clone())
        .collect();
    assert_eq!(
        samples,
        [json!("Kids Movie")],
        "library cards don't leak hidden titles"
    );

    // Episodes follow their show.
    let cartoon = h.item_id("Cartoon").await;
    let seasons = h
        .get(&h.kid, &format!("/api/v1/items/{cartoon}/children"))
        .await
        .1;
    let season = seasons[0]["id"].as_i64().unwrap();
    let episodes = h
        .get(&h.kid, &format!("/api/v1/items/{season}/children"))
        .await
        .1;
    assert_eq!(episodes.as_array().unwrap().len(), 1);
    let (status, _) = h
        .get(&h.kid, &format!("/api/v1/items/{}", episodes[0]["id"]))
        .await;
    assert_eq!(status, StatusCode::OK);
}

#[tokio::test]
async fn hidden_items_and_their_files_are_not_found() {
    let h = home().await;
    let teen = h.item_id("Teen Movie").await;
    let (_, detail) = h.get(&h.owner, &format!("/api/v1/items/{teen}")).await;
    let file = detail["files"][0]["id"].as_i64().unwrap();

    for uri in [
        format!("/api/v1/items/{teen}"),
        format!("/api/v1/items/{teen}/children"),
        format!("/api/v1/items/{teen}/images/poster"),
        format!("/api/v1/files/{file}/info"),
        format!("/api/v1/files/{file}/stream"),
    ] {
        assert_eq!(h.get(&h.kid, &uri).await.0, StatusCode::NOT_FOUND, "{uri}");
    }
    let start = call(
        &h.app,
        Method::POST,
        &format!("/api/v1/files/{file}/playback"),
        Some(&h.kid),
        Some(json!({ "capabilities": {} })),
    )
    .await;
    assert_eq!(start.status(), StatusCode::NOT_FOUND);
    let progress = call(
        &h.app,
        Method::PUT,
        &format!("/api/v1/items/{teen}/progress"),
        Some(&h.kid),
        Some(json!({ "position": 10.0, "duration": 100.0 })),
    )
    .await;
    assert_eq!(progress.status(), StatusCode::NOT_FOUND);

    // Continue watching drops items that became hidden.
    sqlx::query("INSERT INTO user_item_state (user_id, item_id, position, watched, play_count) VALUES (?, ?, 30, 0, 0)")
        .bind(h.kid_id)
        .bind(teen)
        .execute(&h.state.db)
        .await
        .unwrap();
    let (_, list) = h.get(&h.kid, "/api/v1/me/continue").await;
    assert!(list.as_array().unwrap().is_empty());
}

#[tokio::test]
async fn kids_profiles_rules_and_switching() {
    let h = home().await;
    let (admin_id, _) = create_user(&h.app, &h.owner, "admin", "admin").await;
    let patch = |id: i64, body: Value| {
        let app = h.app.clone();
        let owner = h.owner.clone();
        async move {
            call(
                &app,
                Method::PATCH,
                &format!("/api/v1/users/{id}"),
                Some(&owner),
                Some(body),
            )
            .await
        }
    };
    assert_eq!(
        patch(admin_id, json!({ "max_age": 10 })).await.status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        patch(1, json!({ "max_age": 10 })).await.status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        patch(h.kid_id, json!({ "max_age": 30 })).await.status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        json(patch(h.kid_id, json!({ "display_name": "Kiddo" })).await).await["max_age"],
        12,
        "kept when omitted"
    );

    // Promoting a kid lifts the limit; null removes it.
    let promoted = patch(h.kid_id, json!({ "role": "admin" })).await;
    let status = promoted.status();
    let promoted = json(promoted).await;
    assert_eq!(status, StatusCode::OK, "{promoted}");
    assert!(promoted["max_age"].is_null());
    let demoted = json(patch(h.kid_id, json!({ "role": "user", "max_age": 7 })).await).await;
    assert_eq!(demoted["max_age"], 7);
    assert!(json(patch(h.kid_id, json!({ "max_age": null })).await).await["max_age"].is_null());
    assert_eq!(h.titles(&h.kid, h.movies).await.len(), 3);
    patch(h.kid_id, json!({ "max_age": 12 })).await;
}

async fn tag(state: &AppState, title: &str, tags: &str) {
    sqlx::query("UPDATE items SET tags = ? WHERE title = ?")
        .bind(tags)
        .bind(title)
        .execute(&state.db)
        .await
        .unwrap();
}

#[tokio::test]
async fn tags_and_viewing_hours_limit_a_kid() {
    use chrono::Datelike;
    let h = home().await;
    let patch = |body: Value| {
        let (app, owner, id) = (h.app.clone(), h.owner.clone(), h.kid_id);
        async move {
            let response = call(
                &app,
                Method::PATCH,
                &format!("/api/v1/users/{id}"),
                Some(&owner),
                Some(body),
            )
            .await;
            let status = response.status();
            let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
                .await
                .unwrap();
            let body = serde_json::from_slice(&bytes)
                .unwrap_or_else(|_| Value::String(String::from_utf8_lossy(&bytes).into()));
            (status, body)
        }
    };
    tag(&h.state, "Kids Movie", r#"["Horror"]"#).await;
    tag(&h.state, "Teen Movie", r#"["Family"]"#).await;
    tag(&h.state, "Cartoon", r#"["Horror"]"#).await;

    // A blocked tag hides the title, and a show's tag hides its episodes; letter case is ignored.
    let (status, kid) =
        patch(json!({ "max_age": null, "blocked_tags": [" horror ", "HORROR"] })).await;
    assert_eq!(status, StatusCode::OK, "{kid}");
    assert_eq!(
        kid["blocked_tags"],
        json!(["horror"]),
        "trimmed, without repeats"
    );
    assert_eq!(
        h.titles(&h.kid, h.movies).await,
        ["Teen Movie", "Unrated Movie"]
    );
    assert!(h.titles(&h.kid, h.shows).await.is_empty());
    let episode: i64 = sqlx::query_scalar("SELECT id FROM items WHERE kind = 'episode'")
        .fetch_one(&h.state.db)
        .await
        .unwrap();
    assert_eq!(
        h.get(&h.kid, &format!("/api/v1/items/{episode}")).await.0,
        StatusCode::NOT_FOUND
    );

    // An allow-list shows only tagged movies and shows; music is left alone.
    let (_, kid) = patch(json!({ "blocked_tags": [], "allowed_tags": ["family"] })).await;
    assert_eq!(kid["allowed_tags"], json!(["family"]));
    assert_eq!(h.titles(&h.kid, h.movies).await, ["Teen Movie"]);
    assert!(h.titles(&h.kid, h.shows).await.is_empty());
    assert_eq!(h.titles(&h.kid, h.music).await, ["Band"]);
    let (_, kid) = patch(json!({ "allowed_tags": null })).await;
    assert!(kid["allowed_tags"].is_null());
    assert_eq!(h.titles(&h.kid, h.movies).await.len(), 3);

    // Outside the viewing hours nothing plays, and the answer says when it may.
    let today = chrono::Local::now().weekday().number_from_monday();
    let other_days: Vec<u32> = (1..=7).filter(|d| *d != today).collect();
    let (status, _) =
        patch(json!({ "schedule": [{ "days": [8], "from": "10:00", "to": "11:00" }] })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (_, kid) =
        patch(json!({ "schedule": [{ "days": other_days, "from": "00:00", "to": "24:00" }] }))
            .await;
    assert_eq!(kid["schedule"][0]["to"], "24:00");
    let kids = h.item_id("Kids Movie").await;
    let (_, detail) = h.get(&h.owner, &format!("/api/v1/items/{kids}")).await;
    let file = detail["files"][0]["id"].as_i64().unwrap();
    let start = call(
        &h.app,
        Method::POST,
        &format!("/api/v1/files/{file}/playback"),
        Some(&h.kid),
        Some(json!({ "capabilities": {} })),
    )
    .await;
    assert_eq!(start.status(), StatusCode::FORBIDDEN);
    let problem = json(start).await;
    assert!(
        problem["detail"]
            .as_str()
            .unwrap()
            .contains("isn’t allowed right now"),
        "{problem}"
    );
    assert_eq!(
        call(
            &h.app,
            Method::GET,
            &format!("/api/v1/files/{file}/stream"),
            Some(&h.kid),
            None
        )
        .await
        .status(),
        StatusCode::FORBIDDEN
    );
    assert_ne!(
        call(
            &h.app,
            Method::GET,
            &format!("/api/v1/files/{file}/stream"),
            Some(&h.owner),
            None
        )
        .await
        .status(),
        StatusCode::FORBIDDEN,
        "only the kid's hours"
    );
    patch(
        json!({ "schedule": [{ "days": [1, 2, 3, 4, 5, 6, 7], "from": "00:00", "to": "24:00" }] }),
    )
    .await;
    assert_ne!(
        call(
            &h.app,
            Method::GET,
            &format!("/api/v1/files/{file}/stream"),
            Some(&h.kid),
            None
        )
        .await
        .status(),
        StatusCode::FORBIDDEN
    );

    // Admins have no such limits.
    let (admin_id, _) = create_user(&h.app, &h.owner, "admin", "admin").await;
    let response = call(
        &h.app,
        Method::PATCH,
        &format!("/api/v1/users/{admin_id}"),
        Some(&h.owner),
        Some(json!({ "blocked_tags": ["horror"] })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    // Promoting the kid lifts theirs.
    let (_, promoted) = patch(json!({ "role": "admin" })).await;
    assert!(promoted["schedule"].is_null());
}
