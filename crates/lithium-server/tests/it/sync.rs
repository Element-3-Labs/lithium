//! A person's data as stamped entries: newest wins, every write path stamps, entries about titles
//! a server lacks wait for them, and each account only reaches its own.

use crate::common::{self, call, create_library, create_user, json, setup_owner};

use axum::Router;
use axum::http::{Method, StatusCode};
use lithium_server::build_router;
use serde_json::{Value, json};

async fn send(
    app: &Router,
    method: Method,
    uri: &str,
    token: &str,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let response = call(app, method, uri, Some(token), body).await;
    let status = response.status();
    let body = if status == StatusCode::NO_CONTENT {
        Value::Null
    } else {
        json(response).await
    };
    (status, body)
}

async fn push(app: &Router, token: &str, entries: Value) -> Value {
    let (status, body) = send(
        app,
        Method::PUT,
        "/api/v1/me/sync",
        token,
        Some(json!({ "entries": entries })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    body
}

/// Every entry the account has, by key.
async fn entries(app: &Router, token: &str) -> serde_json::Map<String, Value> {
    let (_, page) = send(app, Method::GET, "/api/v1/me/sync", token, None).await;
    page["entries"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| (e["key"].as_str().unwrap().to_owned(), e.clone()))
        .collect()
}

async fn me(app: &Router, token: &str) -> Value {
    send(app, Method::GET, "/api/v1/me", token, None).await.1
}

/// A movies library with The Matrix in it, scanned; returns its id and the movie's.
async fn matrix(
    state: &lithium_server::AppState,
    app: &Router,
    token: &str,
) -> (tempfile::TempDir, i64) {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("The Matrix (1999)/The Matrix (1999).mkv");
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(file, "").unwrap();
    let library = create_library(app, token, "movies", dir.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let movie: i64 = sqlx::query_scalar("SELECT id FROM items WHERE kind = 'movie'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    (dir, movie)
}

/// Gives the movie its TMDB id, as a match would.
async fn match_matrix(state: &lithium_server::AppState, movie: i64) {
    sqlx::query("UPDATE items SET external_ids = '{\"tmdb\":\"603\"}' WHERE id = ?")
        .bind(movie)
        .execute(&state.db)
        .await
        .unwrap();
}

#[tokio::test]
async fn the_newest_change_wins_and_a_tie_keeps_the_stored_one() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let entry = |value: &str, at: i64| json!([{ "key": "setting:audio_language", "value": value, "changed_at": at }]);

    assert_eq!(push(&app, &owner, entry("fre", 2000)).await["kept"], 1);
    assert_eq!(
        me(&app, &owner).await["audio_language"],
        "fre",
        "applied to the account"
    );
    assert_eq!(push(&app, &owner, entry("ger", 3000)).await["kept"], 1);
    assert_eq!(
        push(&app, &owner, entry("ita", 3000)).await["kept"],
        0,
        "a tie keeps the stored one"
    );
    assert_eq!(
        push(&app, &owner, entry("spa", 1000)).await["kept"],
        0,
        "older loses"
    );
    assert_eq!(me(&app, &owner).await["audio_language"], "ger");

    // Invalid, unknown and far-future entries are skipped.
    let far = lithium_server::sync::now_ms() + 3 * 24 * 3600 * 1000;
    let skipped = push(
        &app,
        &owner,
        json!([
            { "key": "setting:audio_language", "value": "ita", "changed_at": far },
            { "key": "setting:equalizer", "value": { "enabled": true, "preset": "rock", "bands": [99,0,0,0,0,0,0,0,0,0], "preamp": 0 }, "changed_at": 5000 },
            { "key": "setting:colour", "value": "blue", "changed_at": 5000 },
            { "key": "nonsense", "value": 1, "changed_at": 5000 },
            { "key": "state:not a ref", "value": {}, "changed_at": 5000 },
        ]),
    )
    .await;
    assert_eq!(skipped["kept"], 0);
    assert_eq!(me(&app, &owner).await["audio_language"], "ger");
}

#[tokio::test]
async fn changes_through_the_api_are_stamped_and_read_after_a_seq() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (_, first) = send(&app, Method::GET, "/api/v1/me/sync", &owner, None).await;
    let before = first["seq"].as_i64().unwrap();
    let started = lithium_server::sync::now_ms();

    let (status, _) = send(
        &app,
        Method::PATCH,
        "/api/v1/me",
        &owner,
        Some(json!({ "audio_language": "fre", "advanced": true })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (_, page) = send(
        &app,
        Method::GET,
        &format!("/api/v1/me/sync?after={before}"),
        &owner,
        None,
    )
    .await;
    let keys: Vec<&str> = page["entries"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["key"].as_str().unwrap())
        .collect();
    assert_eq!(keys.len(), 2, "{keys:?}");
    assert!(keys.contains(&"setting:audio_language") && keys.contains(&"setting:advanced"));
    let language = page["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["key"] == "setting:audio_language")
        .unwrap();
    assert_eq!(language["value"], "fre");
    assert!(language["changed_at"].as_i64().unwrap() >= started);
    assert!(page["seq"].as_i64().unwrap() > before);

    // Only what changed after it.
    let seq = page["seq"].as_i64().unwrap();
    let (_, page) = send(
        &app,
        Method::GET,
        &format!("/api/v1/me/sync?after={seq}"),
        &owner,
        None,
    )
    .await;
    assert_eq!(page["entries"], json!([]));
    assert_eq!(page["seq"], seq);
    assert_eq!(page["more"], false);

    // A change made here always beats what this server held, even stamped ahead of its clock.
    let ahead = lithium_server::sync::now_ms() + 3_600_000;
    push(
        &app,
        &owner,
        json!([{ "key": "setting:equalizer", "value": null, "changed_at": ahead }]),
    )
    .await;
    let eq =
        json!({ "enabled": true, "preset": "rock", "bands": [0,0,0,0,0,0,0,0,0,0], "preamp": 0 });
    send(
        &app,
        Method::PUT,
        "/api/v1/me/equalizer",
        &owner,
        Some(eq.clone()),
    )
    .await;
    let stored = &entries(&app, &owner).await["setting:equalizer"];
    assert!(stored["changed_at"].as_i64().unwrap() > ahead);
    assert_eq!(stored["value"]["preset"], "rock");
}

#[tokio::test]
async fn history_waits_for_a_title_this_server_lacks() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let history = json!({ "position": 420.0, "watched": false, "play_count": 1, "last_played_at": "2026-01-02T03:04:05Z" });
    push(
        &app,
        &owner,
        json!([{ "key": "state:tmdb-603", "value": history, "changed_at": 1000 }]),
    )
    .await;

    let (_media, movie) = matrix(&state, &app, &owner).await;
    let (_, item) = send(
        &app,
        Method::GET,
        &format!("/api/v1/items/{movie}"),
        &owner,
        None,
    )
    .await;
    assert_eq!(item["position"], 0.0, "not matched yet");
    match_matrix(&state, movie).await;
    lithium_server::sync::apply_pending(&state.db)
        .await
        .unwrap();
    let (_, item) = send(
        &app,
        Method::GET,
        &format!("/api/v1/items/{movie}"),
        &owner,
        None,
    )
    .await;
    assert_eq!(item["position"], 420.0);

    // Playing it here stamps the title's entry.
    let (status, _) = send(
        &app,
        Method::PUT,
        &format!("/api/v1/items/{movie}/progress"),
        &owner,
        Some(json!({ "position": 600.0, "duration": 8000.0 })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let stamped = &entries(&app, &owner).await["state:tmdb-603"];
    assert_eq!(stamped["value"]["position"], 600.0);
    assert!(stamped["changed_at"].as_i64().unwrap() > 1000);
}

#[tokio::test]
async fn favorites_are_stamped_per_title_and_a_tombstone_removes_one() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (_media, movie) = matrix(&state, &app, &owner).await;
    match_matrix(&state, movie).await;
    let (_, favorites) = send(
        &app,
        Method::GET,
        "/api/v1/playlists/builtin/favorites",
        &owner,
        None,
    )
    .await;
    let list = favorites["id"].as_i64().unwrap();
    let (status, _) = send(
        &app,
        Method::POST,
        &format!("/api/v1/playlists/{list}/items"),
        &owner,
        Some(json!({ "item_ids": [movie] })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let stamped = entries(&app, &owner).await["favorite:tmdb-603"].clone();
    assert_eq!(stamped["deleted"], false);

    let later = stamped["changed_at"].as_i64().unwrap() + 1;
    push(&app, &owner, json!([{ "key": "favorite:tmdb-603", "value": null, "deleted": true, "changed_at": later }])).await;
    let (_, favorites) = send(
        &app,
        Method::GET,
        "/api/v1/playlists/builtin/favorites",
        &owner,
        None,
    )
    .await;
    assert_eq!(favorites["entries"], json!([]));

    // And one from elsewhere adds it back.
    push(
        &app,
        &owner,
        json!([{ "key": "favorite:tmdb-603", "value": {}, "changed_at": later + 1 }]),
    )
    .await;
    let (_, favorites) = send(
        &app,
        Method::GET,
        "/api/v1/playlists/builtin/favorites",
        &owner,
        None,
    )
    .await;
    assert_eq!(favorites["entries"][0]["item_id"], movie);
}

#[tokio::test]
async fn playlists_travel_whole_and_keep_titles_this_server_lacks() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (_media, movie) = matrix(&state, &app, &owner).await;
    match_matrix(&state, movie).await;
    let id = "0123456789abcdef0123456789abcdef";
    push(
        &app,
        &owner,
        json!([{ "key": format!("playlist:{id}"), "value": { "name": "Weekend", "description": null, "items": ["tmdb-603", "tmdb-604"] }, "changed_at": 1000 }]),
    )
    .await;
    let (_, lists) = send(&app, Method::GET, "/api/v1/playlists", &owner, None).await;
    let weekend = lists
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["name"] == "Weekend")
        .expect("made");
    let list = weekend["id"].as_i64().unwrap();
    let (_, playlist) = send(
        &app,
        Method::GET,
        &format!("/api/v1/playlists/{list}"),
        &owner,
        None,
    )
    .await;
    assert_eq!(playlist["entries"][0]["id"], movie);

    // Renaming it here keeps the title this server lacks in the entry.
    send(
        &app,
        Method::PATCH,
        &format!("/api/v1/playlists/{list}"),
        &owner,
        Some(json!({ "name": "Sunday" })),
    )
    .await;
    let stamped = &entries(&app, &owner).await[&format!("playlist:{id}")];
    assert_eq!(stamped["value"]["name"], "Sunday");
    assert_eq!(stamped["value"]["items"], json!(["tmdb-603", "tmdb-604"]));

    // Deleting it here stamps its removal.
    send(
        &app,
        Method::DELETE,
        &format!("/api/v1/playlists/{list}"),
        &owner,
        None,
    )
    .await;
    assert_eq!(
        entries(&app, &owner).await[&format!("playlist:{id}")]["deleted"],
        true
    );
}

#[tokio::test]
async fn each_account_reaches_only_its_own_entries() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (_, sam) = create_user(&app, &owner, "sam", "user").await;
    send(
        &app,
        Method::PATCH,
        "/api/v1/me",
        &owner,
        Some(json!({ "audio_language": "fre" })),
    )
    .await;
    assert!(
        !entries(&app, &sam)
            .await
            .contains_key("setting:audio_language")
    );
    push(&app, &sam, json!([{ "key": "setting:audio_language", "value": "ger", "changed_at": 9_000_000_000_000_i64 / 10 }])).await;
    assert_eq!(me(&app, &owner).await["audio_language"], "fre");
    assert_eq!(me(&app, &sam).await["audio_language"], "ger");

    // A read token reads, and can't write.
    let response = call(
        &app,
        Method::POST,
        "/api/v1/me/tokens",
        Some(&sam),
        Some(json!({ "name": "reader", "scope": "read", "expires_days": 30 })),
    )
    .await;
    let read = json(response).await["secret"].as_str().unwrap().to_owned();
    assert_eq!(
        send(&app, Method::GET, "/api/v1/me/sync", &read, None)
            .await
            .0,
        StatusCode::OK
    );
    let (status, _) = send(
        &app,
        Method::PUT,
        "/api/v1/me/sync",
        &read,
        Some(json!({ "entries": [] })),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}
