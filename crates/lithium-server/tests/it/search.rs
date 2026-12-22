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

#[tokio::test]
async fn everything_finds_tracks_episodes_and_people_the_caller_may_see() {
    let music = tempfile::tempdir().unwrap();
    let shows = tempfile::tempdir().unwrap();
    let album = music.path().join("Muse/Origin of Symmetry (2001)");
    std::fs::create_dir_all(&album).unwrap();
    std::fs::write(album.join("03 - Plug In Baby.mp3"), b"").unwrap();
    let season = shows.path().join("Breaking Bad/Season 5");
    std::fs::create_dir_all(&season).unwrap();
    std::fs::write(season.join("Breaking Bad - S05E14.mkv"), b"").unwrap();

    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let mut libraries = Vec::new();
    for (kind, dir) in [("music", &music), ("shows", &shows)] {
        let id = common::create_library(&app, &owner, kind, dir.path()).await["id"]
            .as_i64()
            .unwrap();
        state.scanner.wait_idle(id).await;
        libraries.push(id);
    }
    sqlx::query(
        "UPDATE items SET title = 'Ozymandias', sort_title = 'ozymandias' WHERE kind = 'episode'",
    )
    .execute(&state.db)
    .await
    .unwrap();
    sqlx::query("UPDATE items SET min_age = 16 WHERE kind = 'show'")
        .execute(&state.db)
        .await
        .unwrap();
    let show: i64 = sqlx::query_scalar("SELECT id FROM items WHERE kind = 'show'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let person: i64 = sqlx::query_scalar("INSERT INTO people (name, sort_name, updated_at) VALUES ('Bryan Cranston', 'cranston bryan', '2026-01-01T00:00:00Z') RETURNING id")
        .fetch_one(&state.db)
        .await
        .unwrap();
    sqlx::query("INSERT INTO item_credits (item_id, person_id, role, character, position) VALUES (?, ?, 'actor', 'Walter White', 0)")
        .bind(show)
        .bind(person)
        .execute(&state.db)
        .await
        .unwrap();

    let search = |token: String, q: &str| {
        let (app, uri) = (
            app.clone(),
            format!("/api/v1/search/everything?q={}", q.replace(' ', "%20")),
        );
        async move { json(call(&app, Method::GET, &uri, Some(&token), None).await).await }
    };
    let found = search(owner.clone(), "plug in").await;
    assert_eq!(found["items"][0]["item"]["kind"], "track", "{found}");
    assert_eq!(found["items"][0]["context"], "Muse · Origin of Symmetry");
    let found = search(owner.clone(), "ozymandias").await;
    assert_eq!(
        found["items"][0]["context"], "Breaking Bad · S05E14",
        "{found}"
    );
    let found = search(owner.clone(), "cranston").await;
    assert_eq!(found["people"][0]["name"], "Bryan Cranston");
    // Top-level titles come before what they hold.
    let found = search(owner.clone(), "o").await;
    let kinds: Vec<&str> = found["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| f["item"]["kind"].as_str().unwrap())
        .collect();
    let first_child = kinds
        .iter()
        .position(|k| ["track", "album", "season", "episode"].contains(k))
        .unwrap();
    assert!(
        kinds[..first_child]
            .iter()
            .all(|k| ["show", "artist"].contains(k)),
        "{kinds:?}"
    );

    // A kid limited to 12: not the show rated 16, nor its episode, nor who's only in it.
    let (kid_id, kid) = create_user(&app, &owner, "kid", "user").await;
    call(
        &app,
        Method::PATCH,
        &format!("/api/v1/users/{kid_id}"),
        Some(&owner),
        Some(json!({ "max_age": 12 })),
    )
    .await;
    call(
        &app,
        Method::PUT,
        &format!("/api/v1/users/{kid_id}/libraries"),
        Some(&owner),
        Some(json!({ "library_ids": libraries })),
    )
    .await;
    assert_eq!(search(kid.clone(), "ozymandias").await["items"], json!([]));
    assert_eq!(search(kid.clone(), "cranston").await["people"], json!([]));
    assert_eq!(
        search(kid.clone(), "plug in").await["items"][0]["item"]["kind"],
        "track",
        "music has no age limit"
    );

    // A friend sees only the libraries shared with them: none here.
    let (_, friend) = crate::users::remote_user(&state, "adam").await;
    let found = search(friend, "plug in").await;
    assert_eq!(found["items"], json!([]));
}

#[tokio::test]
async fn search_narrows_by_kind_and_years_and_finds_albums_and_songs() {
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (films, music) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    touch(
        &films,
        &["Digital Heat (1995).mkv", "Digital Dreams (2004).mkv"],
    );
    touch(
        &music,
        &[
            "Daft Punk/Discovery/03 - Digital Love.mp3",
            "Daft Punk/Digital Album/01 - Intro.mp3",
        ],
    );
    let mut ids = Vec::new();
    for (kind, dir) in [("movies", &films), ("music", &music)] {
        let id = create_library(&app, &owner, kind, dir.path()).await["id"]
            .as_i64()
            .unwrap();
        state.scanner.wait_idle(id).await;
        ids.push(id);
    }
    let search = |query: &'static str| {
        let (app, owner) = (app.clone(), owner.clone());
        async move { get_json(&app, &format!("/api/v1/search?q=digital{query}"), &owner).await }
    };

    // Without a kind: top-level titles only, as before.
    assert_eq!(
        titles(&search("").await),
        ["Digital Dreams", "Digital Heat"]
    );
    // A kind narrows; albums and songs are found by their own titles, with their artist and album.
    assert_eq!(
        titles(&search("&kind=movie").await),
        ["Digital Dreams", "Digital Heat"]
    );
    assert!(titles(&search("&kind=show").await).is_empty());
    let albums = search("&kind=album").await;
    assert_eq!(titles(&albums), ["Digital Album"]);
    assert_eq!(albums[0]["artist_name"], "Daft Punk");
    assert!(albums[0]["album_title"].is_null());
    let songs = search("&kind=track").await;
    assert_eq!(titles(&songs), ["Digital Love"]);
    assert_eq!(songs[0]["album_title"], "Discovery");
    assert_eq!(songs[0]["artist_name"], "Daft Punk");
    let artist: i64 = sqlx::query_scalar("SELECT id FROM items WHERE kind = 'artist'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(songs[0]["artist_id"], artist);
    // Top-level results carry no music names.
    assert!(search("").await[0]["artist_name"].is_null());
    // An album names its artist wherever it's listed (Home's rows, a library), not only in search.
    let album_id = albums[0]["id"].as_i64().unwrap();
    let album = get_json(&app, &format!("/api/v1/items/{album_id}"), &owner).await;
    assert_eq!(album["artist_name"], "Daft Punk");

    // Years, inclusive; titles without a year are left out.
    assert_eq!(
        titles(&search("&year_from=1990&year_to=1999").await),
        ["Digital Heat"]
    );
    assert_eq!(titles(&search("&year_from=2004").await), ["Digital Dreams"]);
    assert!(titles(&search("&kind=track&year_to=2100").await).is_empty());
    for bad in ["&year_from=2010&year_to=2000", "&kind=song"] {
        let uri = format!("/api/v1/search?q=digital{bad}");
        let response = call(&app, Method::GET, &uri, Some(&owner), None).await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{bad}");
    }

    // A user given only the films doesn't find the songs.
    let (sam_id, sam) = create_user(&app, &owner, "sam", "user").await;
    call(
        &app,
        Method::PUT,
        &format!("/api/v1/users/{sam_id}/libraries"),
        Some(&owner),
        Some(json!({ "library_ids": [ids[0]] })),
    )
    .await;
    assert!(titles(&get_json(&app, "/api/v1/search?q=digital&kind=track", &sam).await).is_empty());
}
