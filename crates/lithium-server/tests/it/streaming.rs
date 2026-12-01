//! Streaming libraries: titles from metadata, files from the server's indexers.

use crate::common;

use axum::Router;
use axum::http::{Method, StatusCode};
use common::{call, create_user, json, setup_owner};
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};

/// Adds an enabled indexer straight into the database (nothing answers at its address).
async fn indexer(state: &AppState) {
    sqlx::query(
        "INSERT INTO indexers (name, kind, url, created_at) VALUES ('Mine', 'torznab', 'http://127.0.0.1:9', '2026-01-01T00:00:00Z')",
    )
    .execute(&state.db)
    .await
    .unwrap();
}

async fn create(app: &Router, token: &str, body: Value) -> (StatusCode, Value) {
    let response = call(
        app,
        Method::POST,
        "/api/v1/libraries",
        Some(token),
        Some(body),
    )
    .await;
    let status = response.status();
    (status, json(response).await)
}

#[tokio::test]
async fn streaming_libraries_need_an_indexer_and_hold_movies_or_shows() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let stream = |kind: &str| json!({ "name": "Stream", "kind": kind, "source": "indexers" });

    let (status, problem) = create(&app, &owner, stream("movies")).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(
        problem["detail"].as_str().unwrap().contains("indexer"),
        "{problem}"
    );

    indexer(&state).await;
    let (status, problem) = create(&app, &owner, stream("music")).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(
        problem["detail"]
            .as_str()
            .unwrap()
            .contains("movies or shows"),
        "{problem}"
    );

    let folder = tempfile::tempdir().unwrap();
    let mut with_folder = stream("movies");
    with_folder["folders"] = json!([folder.path()]);
    let (status, _) = create(&app, &owner, with_folder).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (status, library) = create(&app, &owner, stream("movies")).await;
    assert_eq!(status, StatusCode::CREATED, "{library}");
    assert_eq!(library["source"], "indexers");
    assert_eq!(library["folders"], json!([]));
    assert_eq!(library["catalog_lists"], true);
    assert_eq!(library["catalog_rss"], true);
    assert_eq!(library["scanning"], false);

    // No folders to add later, and no scans.
    let uri = format!("/api/v1/libraries/{}", library["id"]);
    let patch = json!({ "folders": [folder.path()], "catalog_rss": false });
    let response = call(&app, Method::PATCH, &uri, Some(&owner), Some(patch)).await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    let patched = json(
        call(
            &app,
            Method::PATCH,
            &uri,
            Some(&owner),
            Some(json!({ "catalog_rss": false })),
        )
        .await,
    )
    .await;
    assert_eq!(patched["catalog_rss"], false);
    let response = call(
        &app,
        Method::POST,
        &format!("{uri}/scan"),
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::CONFLICT);
}

#[tokio::test]
async fn a_streaming_library_card_counts_its_visible_titles() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    indexer(&state).await;
    let (_, library) = create(
        &app,
        &owner,
        json!({ "name": "Stream", "kind": "movies", "source": "indexers" }),
    )
    .await;
    let id = library["id"].as_i64().unwrap();
    for (n, unavailable) in [(1, 0), (2, 0), (3, 1)] {
        sqlx::query(
            "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at, unavailable)
             VALUES (?, 'movie', ?, ?, ?, '2026-01-01T00:00:00Z', ?)",
        )
        .bind(id)
        .bind(format!("Film {n}"))
        .bind(format!("film {n}"))
        .bind(format!("tmdb:{n}"))
        .bind(unavailable)
        .execute(&state.db)
        .await
        .unwrap();
    }
    let read = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/libraries/{id}"),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(read["stats"]["item_count"], 2);
    assert_eq!(read["stats"]["file_count"], 0);
    assert_eq!(read["stats"]["total_size"], 0);
    assert_eq!(read["stats"]["samples"].as_array().unwrap().len(), 2);
}

#[tokio::test]
async fn scans_never_touch_a_streaming_library() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    indexer(&state).await;
    let (_, library) = create(
        &app,
        &owner,
        json!({ "name": "Stream", "kind": "shows", "source": "indexers" }),
    )
    .await;
    let id = library["id"].as_i64().unwrap();
    sqlx::query(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at)
         VALUES (?, 'show', 'Some Show', 'some show', 'tvmaze:1', '2026-01-01T00:00:00Z')",
    )
    .bind(id)
    .execute(&state.db)
    .await
    .unwrap();

    // Every way a scan starts: direct, requested (quick and deep), a folder's changes, and the
    // background start (which checks every library that is due at once).
    let report = state.scanner.scan(id).await.unwrap();
    assert_eq!(report.removed, 0);
    state.scanner.request(id);
    state.scanner.wait_idle(id).await;
    state
        .scanner
        .request_mode(id, lithium_server::library::scan::Mode::Deep);
    state.scanner.wait_idle(id).await;
    state
        .scanner
        .scan_dirs(id, vec![std::path::PathBuf::from("/tmp")])
        .await
        .unwrap();
    state.scanner.start().await.unwrap();
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    state.scanner.wait_idle(id).await;

    let items: i64 = sqlx::query_scalar("SELECT count(*) FROM items WHERE library_id = ?")
        .bind(id)
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(items, 1);
    let read = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/libraries/{id}"),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert!(read["last_scan_at"].is_null(), "{read}");
}

#[tokio::test]
async fn titles_without_a_release_are_hidden_everywhere() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    indexer(&state).await;
    let (_, library) = create(
        &app,
        &owner,
        json!({ "name": "Stream", "kind": "movies", "source": "indexers" }),
    )
    .await;
    let library_id = library["id"].as_i64().unwrap();
    let mut ids = Vec::new();
    for (title, tmdb, unavailable) in [("Found Film", "1", 0), ("Lost Film", "2", 1)] {
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at, external_ids, unavailable)
             VALUES (?, 'movie', ?, lower(?), ?, '2026-01-01T00:00:00Z', json_object('tmdb', ?), ?) RETURNING id",
        )
        .bind(library_id)
        .bind(title)
        .bind(title)
        .bind(format!("tmdb:{tmdb}"))
        .bind(tmdb)
        .bind(unavailable)
        .fetch_one(&state.db)
        .await
        .unwrap();
        ids.push(id);
    }
    let (user_id, user) = create_user(&app, &owner, "sam", "user").await;
    call(
        &app,
        Method::PUT,
        &format!("/api/v1/libraries/{library_id}/access"),
        Some(&owner),
        Some(json!({ "user_ids": [user_id] })),
    )
    .await;
    let titles = |value: &Value, key: Option<&str>| -> Vec<String> {
        let list = key.map_or(value, |k| &value[k]);
        list.as_array()
            .unwrap()
            .iter()
            .map(|i| i["title"].as_str().unwrap().to_owned())
            .collect()
    };
    let get = |uri: String, token: String| {
        let app = app.clone();
        async move { call(&app, Method::GET, &uri, Some(&token), None).await }
    };

    // Listing, its jump bar, search, lookup and the batch check see only the found film.
    let items = format!("/api/v1/libraries/{library_id}/items");
    let page = json(get(items.clone(), user.clone()).await).await;
    assert_eq!(titles(&page, Some("items")), ["Found Film"]);
    assert_eq!(page["total"], 1);
    let index = json(get(format!("{items}/index"), user.clone()).await).await;
    assert_eq!(index.as_array().unwrap().len(), 1, "{index}");
    let found = json(get("/api/v1/search?q=film".into(), user.clone()).await).await;
    assert_eq!(titles(&found, None), ["Found Film"]);
    let lookup = json(get("/api/v1/items/lookup?tmdb=2".into(), user.clone()).await).await;
    assert_eq!(lookup, json!([]));
    let present = call(
        &app,
        Method::POST,
        "/api/v1/items/present",
        Some(&user),
        Some(json!({ "titles": [{ "kind": "movie", "tmdb": "1" }, { "kind": "movie", "tmdb": "2" }] })),
    )
    .await;
    assert_eq!(json(present).await, json!([true, false]));
    let hidden = get(format!("/api/v1/items/{}", ids[1]), user.clone()).await;
    assert_eq!(hidden.status(), StatusCode::NOT_FOUND);

    // Admins find it on the library's "Not available" filter, and can open it.
    let only_hidden = json(get(format!("{items}?unavailable=true"), owner.clone()).await).await;
    assert_eq!(titles(&only_hidden, Some("items")), ["Lost Film"]);
    let for_user = json(get(format!("{items}?unavailable=true"), user.clone()).await).await;
    assert_eq!(titles(&for_user, Some("items")), ["Found Film"]);
    let opened = get(format!("/api/v1/items/{}", ids[1]), owner.clone()).await;
    assert_eq!(opened.status(), StatusCode::OK);
}
