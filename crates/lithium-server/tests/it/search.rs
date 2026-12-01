use crate::common;

use axum::http::{Method, StatusCode};
use common::{call, create_library, create_user, get, json, setup_owner};
use lithium_server::build_router;
use serde_json::{Value, json};

fn touch(dir: &tempfile::TempDir, files: &[&str]) {
    for file in files {
        let path = dir.path().join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, "").unwrap();
    }
}

fn titles(items: &Value) -> Vec<String> {
    items
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["title"].as_str().unwrap().to_owned())
        .collect()
}

async fn get_json(app: &axum::Router, uri: &str, token: &str) -> Value {
    let response = call(app, Method::GET, uri, Some(token), None).await;
    assert_eq!(response.status(), StatusCode::OK, "{uri}");
    json(response).await
}

#[tokio::test]
async fn search_and_lookup_span_visible_libraries() {
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (films, more, shows) = (
        tempfile::tempdir().unwrap(),
        tempfile::tempdir().unwrap(),
        tempfile::tempdir().unwrap(),
    );
    touch(
        &films,
        &["Big Buck Bunny (2008).mkv", "Night Sky (2021).mkv"],
    );
    touch(&more, &["The Bunny Returns (2010).mkv"]);
    touch(&shows, &["Bunny Show/Season 1/Bunny Show - S01E01.mkv"]);
    let mut ids = Vec::new();
    for (kind, dir) in [("movies", &films), ("movies", &more), ("shows", &shows)] {
        let id = create_library(&app, &owner, kind, dir.path()).await["id"]
            .as_i64()
            .unwrap();
        state.scanner.wait_idle(id).await;
        ids.push(id);
    }
    for (title, external) in [
        ("Big Buck Bunny", r#"{"tmdb":"10378","imdb":"tt1254207"}"#),
        ("Bunny Show", r#"{"tvmaze":"42"}"#),
    ] {
        sqlx::query("UPDATE items SET external_ids = ? WHERE title = ?")
            .bind(external)
            .bind(title)
            .execute(&state.db)
            .await
            .unwrap();
    }

    // Every library, top-level items only, titles starting with the query first.
    let found = get_json(&app, "/api/v1/search?q=bunny", &owner).await;
    assert_eq!(
        titles(&found),
        ["Bunny Show", "Big Buck Bunny", "The Bunny Returns"]
    );
    assert!(titles(&get_json(&app, "/api/v1/search?q=%20", &owner).await).is_empty());
    // Pages continue each other.
    let page = |offset: i64| format!("/api/v1/search?q=bunny&limit=2&offset={offset}");
    let pages = [
        titles(&get_json(&app, &page(0), &owner).await),
        titles(&get_json(&app, &page(2), &owner).await),
    ]
    .concat();
    assert_eq!(pages, titles(&found));
    let response = call(
        &app,
        Method::GET,
        "/api/v1/search?q=bunny&offset=x",
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);

    // Lookup by any provider id, optionally by kind.
    let by_imdb = get_json(&app, "/api/v1/items/lookup?imdb=tt1254207", &owner).await;
    assert_eq!(titles(&by_imdb), ["Big Buck Bunny"]);
    let either = get_json(
        &app,
        "/api/v1/items/lookup?tmdb=nope&tvmaze=42&kind=show",
        &owner,
    )
    .await;
    assert_eq!(titles(&either), ["Bunny Show"]);
    let wrong_kind = get_json(&app, "/api/v1/items/lookup?tvmaze=42&kind=movie", &owner).await;
    assert!(titles(&wrong_kind).is_empty());
    assert!(titles(&get_json(&app, "/api/v1/items/lookup", &owner).await).is_empty());

    // A user sees only the libraries they were given.
    let (sam_id, sam) = create_user(&app, &owner, "sam", "user").await;
    let access = format!("/api/v1/users/{sam_id}/libraries");
    let response = call(
        &app,
        Method::PUT,
        &access,
        Some(&owner),
        Some(json!({ "library_ids": [ids[1]] })),
    )
    .await;
    assert!(response.status().is_success());
    assert_eq!(
        titles(&get_json(&app, "/api/v1/search?q=bunny", &sam).await),
        ["The Bunny Returns"]
    );
    assert!(titles(&get_json(&app, "/api/v1/items/lookup?tmdb=10378", &sam).await).is_empty());

    // A kids profile doesn't find unrated or older titles.
    sqlx::query("UPDATE items SET min_age = 6 WHERE title = 'Big Buck Bunny'")
        .execute(&state.db)
        .await
        .unwrap();
    let (kid_id, kid) = create_user(&app, &owner, "kid", "user").await;
    let uri = format!("/api/v1/users/{kid_id}");
    call(
        &app,
        Method::PATCH,
        &uri,
        Some(&owner),
        Some(json!({ "max_age": 12 })),
    )
    .await;
    call(
        &app,
        Method::PUT,
        &format!("/api/v1/users/{kid_id}/libraries"),
        Some(&owner),
        Some(json!({ "library_ids": ids })),
    )
    .await;
    assert_eq!(
        titles(&get_json(&app, "/api/v1/search?q=bunny", &kid).await),
        ["Big Buck Bunny"]
    );

    // Signed-out requests are refused.
    assert_eq!(
        get(&app, "/api/v1/search?q=bunny").await.status(),
        StatusCode::UNAUTHORIZED
    );
}

#[tokio::test]
async fn present_answers_each_title_in_order() {
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (films, shows) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    touch(&films, &["Big Buck Bunny (2008).mkv"]);
    touch(&shows, &["Bunny Show/Season 1/Bunny Show - S01E01.mkv"]);
    let mut ids = Vec::new();
    for (kind, dir) in [("movies", &films), ("shows", &shows)] {
        let id = create_library(&app, &owner, kind, dir.path()).await["id"]
            .as_i64()
            .unwrap();
        state.scanner.wait_idle(id).await;
        ids.push(id);
    }
    for (title, external) in [
        ("Big Buck Bunny", r#"{"tmdb":"10378"}"#),
        ("Bunny Show", r#"{"thetvdb":"77"}"#),
    ] {
        sqlx::query("UPDATE items SET external_ids = ? WHERE title = ?")
            .bind(external)
            .bind(title)
            .execute(&state.db)
            .await
            .unwrap();
    }
    let present = |token: &str, body: Value| {
        let (app, token) = (app.clone(), token.to_owned());
        async move {
            call(
                &app,
                Method::POST,
                "/api/v1/items/present",
                Some(&token),
                Some(body),
            )
            .await
        }
    };
    let asked = json!({ "titles": [
        { "kind": "movie", "tmdb": "10378" },
        { "kind": "movie", "tmdb": "999" },
        // A TVmaze id the server doesn't know, and the TheTVDB id it does.
        { "kind": "show", "tvmaze": "5", "thetvdb": "77" },
        { "kind": "movie", "thetvdb": "77" },
        { "kind": "movie" },
    ]});
    let response = present(&owner, asked.clone()).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(
        json(response).await,
        json!([true, false, true, false, false])
    );

    // A user without access to the shows library.
    let (sam_id, sam) = create_user(&app, &owner, "sam", "user").await;
    call(
        &app,
        Method::PUT,
        &format!("/api/v1/users/{sam_id}/libraries"),
        Some(&owner),
        Some(json!({ "library_ids": [ids[0]] })),
    )
    .await;
    assert_eq!(
        json(present(&sam, asked).await).await,
        json!([true, false, false, false, false])
    );

    // At most 1000 titles.
    let many: Vec<Value> = (0..1001)
        .map(|n| json!({ "tmdb": n.to_string() }))
        .collect();
    let response = present(&owner, json!({ "titles": many })).await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}
