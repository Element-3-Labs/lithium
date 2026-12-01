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

    // Kids profiles are on the switcher without a PIN, and switching needs none.
    let profiles = h.get(&h.owner, "/api/v1/profiles").await.1;
    assert_eq!(profiles[0]["display_name"], "Kiddo");
    assert_eq!(profiles[0]["has_pin"], false);
    let response = call(
        &h.app,
        Method::POST,
        "/api/v1/auth/switch",
        Some(&h.owner),
        Some(json!({ "user_id": h.kid_id })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let tv = json(response).await["token"].as_str().unwrap().to_owned();
    // ...but the kid can't switch back to the owner, who has no PIN.
    let back = call(
        &h.app,
        Method::POST,
        "/api/v1/auth/switch",
        Some(&tv),
        Some(json!({ "user_id": 1 })),
    )
    .await;
    assert_eq!(back.status(), StatusCode::UNAUTHORIZED);
}
