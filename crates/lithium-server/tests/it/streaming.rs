//! Streaming libraries: titles from metadata, files from the server's indexers.

use crate::common;

use axum::Router;
use axum::extract::Path;
use axum::http::{Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use common::{call, create_user, json, setup_owner};
use lithium_server::metadata::ProviderUrls;
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};

/// TVmaze show searches made, across tests (only the RSS test searches).
static SHOW_SEARCHES: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

/// TMDB and TVmaze as far as these tests need: movie 603, and show 169 (TheTVDB 81189) with a
/// season of two episodes and a special.
pub(crate) async fn providers() -> ProviderUrls {
    async fn movie(Path(id): Path<String>) -> Response {
        match id.as_str() {
            "603" => axum::Json(json!({ "id": 603, "title": "The Matrix", "release_date": "1999-03-30",
                "overview": "A hacker.", "genres": [{ "name": "Action" }], "imdb_id": "tt0133093" }))
            .into_response(),
            _ => StatusCode::NOT_FOUND.into_response(),
        }
    }
    async fn show(Path(id): Path<String>) -> Response {
        match id.as_str() {
            "169" => axum::Json(
                json!({ "id": 169, "name": "Breaking Bad", "premiered": "2008-01-20",
                "genres": ["Drama"], "externals": { "thetvdb": 81189, "imdb": "tt0903747" } }),
            )
            .into_response(),
            _ => StatusCode::NOT_FOUND.into_response(),
        }
    }
    async fn lookup(axum::extract::RawQuery(q): axum::extract::RawQuery) -> Response {
        match q.as_deref() {
            Some("thetvdb=81189") => axum::Json(json!({ "id": 169 })).into_response(),
            _ => StatusCode::NOT_FOUND.into_response(),
        }
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let page = |ids: &[i64]| {
        let results: Vec<Value> = ids.iter().map(|id| json!({ "id": id })).collect();
        axum::Json(json!({ "results": results, "total_pages": 1 }))
    };
    let (popular_movies, popular_shows) = (page(&[603, 604]), page(&[1396]));
    let airing = json!([{ "season": 2, "number": 1, "airdate": "2026-12-01",
        "show": { "id": 169, "name": "Breaking Bad" } }]);
    let app = Router::new()
        .route(
            "/tmdb/movie/popular",
            get(move || async move { popular_movies }),
        )
        .route(
            "/tmdb/tv/popular",
            get(move || async move { popular_shows }),
        )
        .route(
            "/tmdb/tv/1396/external_ids",
            get(|| async { axum::Json(json!({ "tvdb_id": 81189, "imdb_id": "tt0903747" })) }),
        )
        .route("/tvmaze/schedule", {
            let airing = airing.clone();
            get(move || async move { axum::Json(airing) })
        })
        .route(
            "/tvmaze/schedule/web",
            get(|| async { axum::Json(json!([])) }),
        )
        .route(
            "/tmdb/search/movie",
            get(|| async {
                axum::Json(json!({ "results": [
                    { "id": 603, "title": "The Matrix", "release_date": "1999-03-30" },
                    { "id": 9999, "title": "The Matrix", "release_date": "2021-01-01" },
                ] }))
            }),
        )
        .route(
            "/tvmaze/search/shows",
            get(|axum::extract::RawQuery(q): axum::extract::RawQuery| async move {
                SHOW_SEARCHES.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                if q.is_some_and(|q| q.contains("breaking")) {
                    axum::Json(json!([{ "score": 0.9, "show": { "id": 169, "name": "Breaking Bad", "premiered": "2008-01-20" } }]))
                } else {
                    axum::Json(json!([]))
                }
            }),
        )
        .route("/tmdb/movie/{id}", get(movie))
        .route("/tvmaze/shows/{id}", get(show))
        .route("/tvmaze/lookup/shows", get(lookup))
        .route(
            "/tvmaze/shows/{id}/seasons",
            get(|| async { axum::Json(json!([{ "number": 1, "premiereDate": "2008-01-20" }])) }),
        )
        .route(
            "/tvmaze/shows/{id}/episodes",
            get(|| async {
                axum::Json(json!([
                    { "id": 1, "name": "Pilot", "season": 1, "number": 1, "airdate": "2008-01-20" },
                    { "id": 2, "name": "Cat's in the Bag...", "season": 1, "number": 2, "airdate": "2008-01-27" },
                    { "id": 3, "name": "Minisode", "season": 1, "number": null, "airdate": "2009-02-17" },
                ]))
            }),
        );
    tokio::spawn(axum::serve(listener, app).into_future());
    let offline = "http://127.0.0.1:9".to_owned();
    ProviderUrls {
        tmdb_api: format!("{base}/tmdb"),
        tmdb_images: offline.clone(),
        tvmaze_api: format!("{base}/tvmaze"),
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
    }
}

/// Adds an enabled indexer straight into the database (nothing answers at its address).
async fn indexer(state: &AppState) {
    sqlx::query(
        "INSERT INTO indexers (name, kind, url, created_at) VALUES ('Mine', 'torznab', 'http://127.0.0.1:9', '2026-01-01T00:00:00Z')",
    )
    .execute(&state.db)
    .await
    .unwrap();
}

pub(crate) async fn create(app: &Router, token: &str, body: Value) -> (StatusCode, Value) {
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
    for (title, tmdb, unavailable) in [
        ("Found Film", "1", 0),
        ("Lost Film", "2", 1),
        ("Waiting Film", "3", 1),
    ] {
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
    // The waiting film's first check hasn't run: once matched, it is shown, marked as checking.
    sqlx::query("UPDATE items SET metadata_status = 'matched' WHERE id = ?")
        .bind(ids[2])
        .execute(&state.db)
        .await
        .unwrap();
    sqlx::query("INSERT INTO availability (item_id, state, next_check_at) VALUES (?, 'pending', '2026-01-01T00:00:00Z')")
        .bind(ids[2])
        .execute(&state.db)
        .await
        .unwrap();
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

    // Listing, its jump bar, search, lookup and the batch check see the found and waiting films.
    let items = format!("/api/v1/libraries/{library_id}/items");
    let page = json(get(items.clone(), user.clone()).await).await;
    assert_eq!(titles(&page, Some("items")), ["Found Film", "Waiting Film"]);
    assert_eq!(page["total"], 2);
    let index = json(get(format!("{items}/index"), user.clone()).await).await;
    assert_eq!(index.as_array().unwrap().len(), 2, "{index}");
    let found = json(get("/api/v1/search?q=film".into(), user.clone()).await).await;
    assert_eq!(titles(&found, None), ["Found Film", "Waiting Film"]);
    assert_eq!(found[1]["stream_state"], "pending");
    let card = json(get(format!("/api/v1/libraries/{library_id}"), user.clone()).await).await;
    assert_eq!(card["stats"]["item_count"], 2, "{card}");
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

    // Presence says how: a stream, a stream being checked, nothing, or their own copy.
    let folder = tempfile::tempdir().unwrap();
    let (_, own) = create(
        &app,
        &owner,
        json!({ "name": "Own", "kind": "movies", "folders": [folder.path()] }),
    )
    .await;
    // After the new library's first scan, which would drop an item without a file.
    state.scanner.wait_idle(own["id"].as_i64().unwrap()).await;
    sqlx::query(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at, external_ids)
         VALUES (?, 'movie', 'Own Film', 'own film', 'tmdb:4', '2026-01-01T00:00:00Z', json_object('tmdb', '4'))",
    )
    .bind(own["id"].as_i64().unwrap())
    .execute(&state.db)
    .await
    .unwrap();
    let titles_asked: Vec<Value> = (1..=4)
        .map(|n| json!({ "kind": "movie", "tmdb": n.to_string() }))
        .collect();
    let asked = json!({ "titles": titles_asked.clone() });
    let presence = call(
        &app,
        Method::POST,
        "/api/v1/items/presence",
        Some(&owner),
        Some(asked),
    )
    .await;
    assert_eq!(
        json(presence).await,
        json!(["stream", "none", "checking", "here"])
    );
    // Watched (their copy or a stream): it says so instead.
    let own_film: i64 = sqlx::query_scalar("SELECT id FROM items WHERE title = 'Own Film'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    for id in [ids[0], own_film] {
        let marked = call(
            &app,
            Method::PUT,
            &format!("/api/v1/items/{id}/watched"),
            Some(&owner),
            None,
        )
        .await;
        assert!(marked.status().is_success());
    }
    let presence = call(
        &app,
        Method::POST,
        "/api/v1/items/presence",
        Some(&owner),
        Some(json!({ "titles": titles_asked })),
    )
    .await;
    assert_eq!(
        json(presence).await,
        json!(["watched", "none", "checking", "watched"])
    );
    let hidden = get(format!("/api/v1/items/{}", ids[1]), user.clone()).await;
    assert_eq!(hidden.status(), StatusCode::NOT_FOUND);

    // Admins find it on the library's "Not available" filter, and can open it.
    let only_hidden = json(get(format!("{items}?unavailable=true"), owner.clone()).await).await;
    assert_eq!(titles(&only_hidden, Some("items")), ["Lost Film"]);
    let for_user = json(get(format!("{items}?unavailable=true"), user.clone()).await).await;
    assert_eq!(
        titles(&for_user, Some("items")),
        ["Found Film", "Waiting Film"]
    );
    let opened = get(format!("/api/v1/items/{}", ids[1]), owner.clone()).await;
    assert_eq!(opened.status(), StatusCode::OK);
}

#[tokio::test]
async fn titles_are_added_by_id_with_their_episodes() {
    let data = tempfile::tempdir().unwrap();
    let state = AppState::open_with(data.path(), providers().await)
        .await
        .unwrap();
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    call(
        &app,
        Method::PUT,
        "/api/v1/settings/metadata",
        Some(&owner),
        Some(json!({ "tmdb_api_key": "test-key" })),
    )
    .await;
    indexer(&state).await;
    let (_, movies) = create(
        &app,
        &owner,
        json!({ "name": "Stream movies", "kind": "movies", "source": "indexers", "catalog_lists": false }),
    )
    .await;
    let (_, shows) = create(
        &app,
        &owner,
        json!({ "name": "Stream shows", "kind": "shows", "source": "indexers", "catalog_lists": false }),
    )
    .await;
    let (sam_id, sam) = create_user(&app, &owner, "sam", "user").await;
    let (robin_id, robin) = create_user(&app, &owner, "robin", "user").await;
    for library in [&movies, &shows] {
        call(
            &app,
            Method::PUT,
            &format!("/api/v1/libraries/{}/access", library["id"]),
            Some(&owner),
            Some(json!({ "user_ids": [sam_id, robin_id] })),
        )
        .await;
    }
    let add = |library: &Value, token: &str, body: Value| {
        let (app, token) = (app.clone(), token.to_owned());
        let uri = format!("/api/v1/libraries/{}/titles", library["id"]);
        async move {
            let response = call(&app, Method::POST, &uri, Some(&token), Some(body)).await;
            let status = response.status();
            (status, json(response).await)
        }
    };

    // A movie by its TMDB id, once; while it's checked its page opens, and once its metadata is
    // in, it is listed.
    let (status, movie) = add(&movies, &sam, json!({ "provider": "tmdb", "id": "603" })).await;
    assert_eq!(status, StatusCode::CREATED, "{movie}");
    let (status, again) = add(&movies, &robin, json!({ "provider": "tmdb", "id": "603" })).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(again["id"], movie["id"]);
    let uri = format!("/api/v1/items/{}", movie["id"]);
    let status = |token: &str| {
        let (app, uri, token) = (app.clone(), uri.clone(), token.to_owned());
        async move {
            call(&app, Method::GET, &uri, Some(&token), None)
                .await
                .status()
        }
    };
    assert_eq!(status(&sam).await, StatusCode::OK);
    assert_eq!(status(&robin).await, StatusCode::OK);
    state.metadata.wait_idle().await;
    let listed = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/libraries/{}/items", movies["id"]),
            Some(&sam),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(listed["total"], 1);
    let read = json(call(&app, Method::GET, &uri, Some(&sam), None).await).await;
    assert_eq!(read["title"], "The Matrix");
    assert_eq!(read["metadata_status"], "matched");

    // A show by its TheTVDB id, kept under its TVmaze id, with seasons and episodes.
    let (status, show) = add(
        &shows,
        &sam,
        json!({ "provider": "thetvdb", "id": "81189" }),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{show}");
    let (_, same) = add(&shows, &sam, json!({ "provider": "tvmaze", "id": "169" })).await;
    assert_eq!(same["id"], show["id"]);
    state.metadata.wait_idle().await;
    let seasons = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/items/{}/children", show["id"]),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    let names: Vec<&str> = seasons
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["title"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["Specials", "Season 1"]);
    let season_one = &seasons[1]["id"];
    let episodes = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/items/{season_one}/children"),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    let episodes: Vec<(i64, &str)> = episodes
        .as_array()
        .unwrap()
        .iter()
        .map(|e| {
            (
                e["index_number"].as_i64().unwrap(),
                e["title"].as_str().unwrap(),
            )
        })
        .collect();
    assert_eq!(episodes, [(1, "Pilot"), (2, "Cat's in the Bag...")]);

    // Wrong library, provider or access.
    let folder = tempfile::tempdir().unwrap();
    let local = common::create_library(&app, &owner, "movies", folder.path()).await;
    let (status, _) = add(&local, &owner, json!({ "provider": "tmdb", "id": "603" })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) = add(
        &movies,
        &owner,
        json!({ "provider": "tvmaze", "id": "169" }),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (_, stranger) = create_user(&app, &owner, "kim", "user").await; // no access
    let (status, _) = add(
        &movies,
        &stranger,
        json!({ "provider": "tmdb", "id": "603" }),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

/// The provider refs (`tmdb:603`) of a library's top-level items, sorted.
async fn refs(state: &AppState, library: &Value) -> Vec<String> {
    sqlx::query_scalar(
        "SELECT match_key FROM items WHERE library_id = ? AND parent_id IS NULL ORDER BY match_key",
    )
    .bind(library["id"].as_i64().unwrap())
    .fetch_all(&state.db)
    .await
    .unwrap()
}

#[tokio::test]
async fn a_new_streaming_library_fills_from_the_provider_lists() {
    let data = tempfile::tempdir().unwrap();
    let state = AppState::open_with(data.path(), providers().await)
        .await
        .unwrap();
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    indexer(&state).await;

    // Without a TMDB key: shows come from TVmaze's schedule, movies from nowhere yet.
    let (_, shows) = create(
        &app,
        &owner,
        json!({ "name": "Shows", "kind": "shows", "source": "indexers" }),
    )
    .await;
    let (_, movies) = create(
        &app,
        &owner,
        json!({ "name": "Movies", "kind": "movies", "source": "indexers" }),
    )
    .await;
    state.catalog.wait_idle().await;
    assert_eq!(refs(&state, &shows).await, ["tvmaze:169"]);
    assert!(refs(&state, &movies).await.is_empty());

    // With one: TMDB's lists, a TMDB show found on TVmaze through its TheTVDB id.
    call(
        &app,
        Method::PUT,
        "/api/v1/settings/metadata",
        Some(&owner),
        Some(json!({ "tmdb_api_key": "test-key" })),
    )
    .await;
    let (_, more_shows) = create(
        &app,
        &owner,
        json!({ "name": "More shows", "kind": "shows", "source": "indexers" }),
    )
    .await;
    let (_, more_movies) = create(
        &app,
        &owner,
        json!({ "name": "More movies", "kind": "movies", "source": "indexers" }),
    )
    .await;
    state.catalog.wait_idle().await;
    assert_eq!(refs(&state, &more_shows).await, ["tvmaze:169"]);
    assert_eq!(refs(&state, &more_movies).await, ["tmdb:603", "tmdb:604"]);
    let refreshed = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/libraries/{}", more_movies["id"]),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert!(refreshed["last_scan_at"].is_string(), "{refreshed}");
    state.metadata.wait_idle().await;
    let refreshed = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/libraries/{}", more_movies["id"]),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    // Titles waiting for their first check are listed (marked as checking).
    assert_eq!(refreshed["stats"]["item_count"], 2);

    // The TMDB show's TVmaze id is remembered for the next refresh.
    let mapped: String = sqlx::query_scalar(
        "SELECT provider || ':' || provider_id FROM catalog_names WHERE name = 'tmdb:1396'",
    )
    .fetch_one(&state.db)
    .await
    .unwrap();
    assert_eq!(mapped, "tvmaze:169");

    // Lists off: nothing comes from them.
    let (_, quiet) = create(
        &app,
        &owner,
        json!({ "name": "Quiet", "kind": "movies", "source": "indexers", "catalog_lists": false }),
    )
    .await;
    state.catalog.wait_idle().await;
    assert!(refs(&state, &quiet).await.is_empty());
}

#[tokio::test]
async fn a_title_asked_for_is_checked_at_once_even_over_the_budget() {
    let data = tempfile::tempdir().unwrap();
    let state = AppState::open_with(data.path(), providers().await)
        .await
        .unwrap();
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    call(
        &app,
        Method::PUT,
        "/api/v1/settings/metadata",
        Some(&owner),
        Some(json!({ "tmdb_api_key": "test-key" })),
    )
    .await;
    let feed = torznab(&["The.Matrix.1999.1080p.BluRay.x264-GRP"]).await;
    // One background search an hour, spent by the first title.
    call(
        &app,
        Method::POST,
        "/api/v1/indexers",
        Some(&owner),
        Some(json!({ "name": "Feed", "kind": "torznab", "url": feed, "searches_per_hour": 1 })),
    )
    .await;
    let quiet = |name: &str, kind: &str| json!({ "name": name, "kind": kind, "source": "indexers", "catalog_lists": false, "catalog_rss": false });
    let (_, movies) = create(&app, &owner, quiet("Movies", "movies")).await;
    let (_, shows) = create(&app, &owner, quiet("Shows", "shows")).await;
    let add = |library: &Value, body: Value| {
        let (app, owner) = (app.clone(), owner.clone());
        let uri = format!("/api/v1/libraries/{}/titles", library["id"]);
        async move { json(call(&app, Method::POST, &uri, Some(&owner), Some(body)).await).await }
    };
    add(&shows, json!({ "provider": "tvmaze", "id": "169" })).await;
    state.metadata.wait_idle().await;
    state.availability.request(&state);
    state.availability.wait_idle().await;

    // The budget is spent, yet the movie asked for is searched right away.
    let movie = add(&movies, json!({ "provider": "tmdb", "id": "603" })).await;
    let id = movie["id"].as_i64().unwrap();
    let mut checked = String::new();
    for _ in 0..100 {
        checked = sqlx::query_scalar("SELECT state FROM availability WHERE item_id = ?")
            .bind(id)
            .fetch_one(&state.db)
            .await
            .unwrap();
        if checked != "pending" {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    assert_eq!(checked, "available");

    // Found without a release two hours ago, asked for again: checked again, at once.
    sqlx::query(
        "UPDATE availability SET state = 'unavailable', checked_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-2 hours'),
            next_check_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '+1 day') WHERE item_id = ?",
    )
    .bind(id)
    .execute(&state.db)
    .await
    .unwrap();
    add(&movies, json!({ "provider": "tmdb", "id": "603" })).await;
    for _ in 0..100 {
        checked = sqlx::query_scalar("SELECT state FROM availability WHERE item_id = ?")
            .bind(id)
            .fetch_one(&state.db)
            .await
            .unwrap();
        if checked == "available" {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    assert_eq!(checked, "available");
}

/// A Torznab indexer whose feed (any search) lists `titles`.
pub(crate) async fn torznab(titles: &'static [&'static str]) -> String {
    let caps = r#"<caps><searching><search available="yes" supportedParams="q"/>
<movie-search available="yes" supportedParams="q,imdbid"/><tv-search available="yes" supportedParams="q,season,ep,tvdbid"/></searching></caps>"#;
    let items: String = titles
        .iter()
        .enumerate()
        .map(|(n, title)| {
            // From 1: an all-zero hash is a site's "no results" placeholder.
            let n = n + 1;
            format!(r#"<item><title>{title}</title><guid>g{n}</guid><link>magnet:?xt=urn:btih:{n:040}</link><size>8589934592</size>
<torznab:attr name="seeders" value="10"/></item>"#)
        })
        .collect();
    let feed = format!(
        r#"<rss xmlns:torznab="http://torznab.com/schemas/2015/feed"><channel>{items}</channel></rss>"#
    );
    let api = move |axum::extract::RawQuery(q): axum::extract::RawQuery| {
        let body = if q.is_some_and(|q| q.contains("t=caps")) {
            caps.to_owned()
        } else {
            feed.clone()
        };
        async move { body }
    };
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(axum::serve(listener, Router::new().route("/api", get(api))).into_future());
    base
}

#[tokio::test]
async fn releases_on_the_feed_add_their_titles() {
    let data = tempfile::tempdir().unwrap();
    let state = AppState::open_with(data.path(), providers().await)
        .await
        .unwrap();
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    call(
        &app,
        Method::PUT,
        "/api/v1/settings/metadata",
        Some(&owner),
        Some(json!({ "tmdb_api_key": "test-key" })),
    )
    .await;
    let feed = torznab(&[
        "Breaking.Bad.S02E03.1080p.WEB-DL.x264-GRP",
        "The.Matrix.1999.1080p.BluRay.x264-GRP",
        // A year no Matrix film has: nothing is added for it.
        "The.Matrix.2005.720p.HDTV.x264-OLD",
    ])
    .await;
    let response = call(
        &app,
        Method::POST,
        "/api/v1/indexers",
        Some(&owner),
        Some(json!({ "name": "Feed", "kind": "torznab", "url": feed })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::CREATED);
    let quiet = |name: &str, kind: &str| json!({ "name": name, "kind": kind, "source": "indexers", "catalog_lists": false });
    let (_, shows) = create(&app, &owner, quiet("Shows", "shows")).await;
    let (_, movies) = create(&app, &owner, quiet("Movies", "movies")).await;
    let (_, no_rss) = create(
        &app,
        &owner,
        json!({ "name": "No RSS", "kind": "movies", "source": "indexers", "catalog_lists": false, "catalog_rss": false }),
    )
    .await;

    lithium_server::acquire::monitor::rss(&state).await.unwrap();
    assert_eq!(refs(&state, &shows).await, ["tvmaze:169"]);
    assert_eq!(refs(&state, &movies).await, ["tmdb:603"]);
    assert!(refs(&state, &no_rss).await.is_empty());

    // The names were looked up once: the next feed needs no lookup.
    let searches = SHOW_SEARCHES.load(std::sync::atomic::Ordering::SeqCst);
    lithium_server::acquire::monitor::rss(&state).await.unwrap();
    assert_eq!(
        SHOW_SEARCHES.load(std::sync::atomic::Ordering::SeqCst),
        searches
    );
}

#[tokio::test]
async fn titles_are_shown_once_a_release_is_found() {
    let data = tempfile::tempdir().unwrap();
    let state = AppState::open_with(data.path(), providers().await)
        .await
        .unwrap();
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    call(
        &app,
        Method::PUT,
        "/api/v1/settings/metadata",
        Some(&owner),
        Some(json!({ "tmdb_api_key": "test-key" })),
    )
    .await;
    let feed = torznab(&["The.Matrix.1999.1080p.BluRay.x264-GRP"]).await;
    call(
        &app,
        Method::POST,
        "/api/v1/indexers",
        Some(&owner),
        Some(json!({ "name": "Feed", "kind": "torznab", "url": feed })),
    )
    .await;
    let quiet = |name: &str, kind: &str| json!({ "name": name, "kind": kind, "source": "indexers", "catalog_lists": false, "catalog_rss": false });
    let (_, movies) = create(&app, &owner, quiet("Movies", "movies")).await;
    let (_, shows) = create(&app, &owner, quiet("Shows", "shows")).await;
    let add = |library: &Value, body: Value| {
        let (app, owner) = (app.clone(), owner.clone());
        let uri = format!("/api/v1/libraries/{}/titles", library["id"]);
        async move { json(call(&app, Method::POST, &uri, Some(&owner), Some(body)).await).await }
    };
    let movie = add(&movies, json!({ "provider": "tmdb", "id": "603" })).await;
    let show = add(&shows, json!({ "provider": "tvmaze", "id": "169" })).await;
    state.metadata.wait_idle().await;
    // What the server does on `metadata.updated`: the titles now matched are checked.
    state.availability.request(&state);
    state.availability.wait_idle().await;

    // Found: listed, with what was kept.
    let row: (String, String, i64, String) = sqlx::query_as(
        "SELECT state, quality, seeders, release_title FROM availability WHERE item_id = ?",
    )
    .bind(movie["id"].as_i64().unwrap())
    .fetch_one(&state.db)
    .await
    .unwrap();
    assert_eq!(
        row,
        (
            "available".into(),
            "bluray-1080p".into(),
            10,
            "The.Matrix.1999.1080p.BluRay.x264-GRP".into()
        )
    );
    let page = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/libraries/{}/items", movies["id"]),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(page["total"], 1);

    // Not found: hidden, and looked at again in a day.
    let (state_of, days): (String, f64) = sqlx::query_as(
        "SELECT state, julianday(next_check_at) - julianday('now') FROM availability WHERE item_id = ?",
    )
    .bind(show["id"].as_i64().unwrap())
    .fetch_one(&state.db)
    .await
    .unwrap();
    assert_eq!(state_of, "unavailable");
    assert!((0.9..1.1).contains(&days), "{days}");

    // The title's detail says what it streams from; an episode tells its show's.
    let detail = |id: &Value| {
        let (app, owner, uri) = (app.clone(), owner.clone(), format!("/api/v1/items/{id}"));
        async move { json(call(&app, Method::GET, &uri, Some(&owner), None).await).await }
    };
    let stream = detail(&movie["id"]).await["stream"].clone();
    assert_eq!(stream["state"], "available");
    assert_eq!(stream["quality"], "bluray-1080p");
    assert_eq!(stream["seeders"], 10);
    assert!(stream["checked_at"].is_string());
    let episode: i64 = sqlx::query_scalar(
        "SELECT e.id FROM items e JOIN items s ON s.id = e.parent_id WHERE s.parent_id = ? LIMIT 1",
    )
    .bind(show["id"].as_i64().unwrap())
    .fetch_one(&state.db)
    .await
    .unwrap();
    assert_eq!(
        detail(&json!(episode)).await["stream"]["state"],
        "unavailable"
    );
    let page = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/libraries/{}/items", shows["id"]),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(page["total"], 0);
}

#[tokio::test]
async fn an_unreachable_indexer_says_nothing_about_a_title() {
    let data = tempfile::tempdir().unwrap();
    let state = AppState::open_with(data.path(), providers().await)
        .await
        .unwrap();
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    call(
        &app,
        Method::PUT,
        "/api/v1/settings/metadata",
        Some(&owner),
        Some(json!({ "tmdb_api_key": "test-key" })),
    )
    .await;
    indexer(&state).await;
    let (_, movies) = create(
        &app,
        &owner,
        json!({ "name": "Movies", "kind": "movies", "source": "indexers", "catalog_lists": false }),
    )
    .await;
    let uri = format!("/api/v1/libraries/{}/titles", movies["id"]);
    let movie = json(
        call(
            &app,
            Method::POST,
            &uri,
            Some(&owner),
            Some(json!({ "provider": "tmdb", "id": "603" })),
        )
        .await,
    )
    .await;
    state.metadata.wait_idle().await;
    // What the server does on `metadata.updated`: the titles now matched are checked.
    state.availability.request(&state);
    state.availability.wait_idle().await;
    let checked: (String, Option<String>) =
        sqlx::query_as("SELECT state, checked_at FROM availability WHERE item_id = ?")
            .bind(movie["id"].as_i64().unwrap())
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert_eq!(checked, ("pending".into(), None));
}

/// A Torznab indexer listing one release, `title`, whose link is `link`.
async fn feed_of(title: &'static str, link: String) -> String {
    let caps = r#"<caps><searching><search available="yes" supportedParams="q"/>
<movie-search available="yes" supportedParams="q,imdbid"/><tv-search available="yes" supportedParams="q,season,ep,tvdbid"/></searching></caps>"#;
    let feed = format!(
        r#"<rss xmlns:torznab="http://torznab.com/schemas/2015/feed"><channel><item><title>{title}</title><guid>real</guid>
<link>{link}</link><size>8589934592</size><torznab:attr name="seeders" value="5"/></item></channel></rss>"#
    );
    let api = move |axum::extract::RawQuery(q): axum::extract::RawQuery| {
        let body = if q.is_some_and(|q| q.contains("t=caps")) {
            caps.to_owned()
        } else {
            feed.clone()
        };
        async move { body }
    };
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(axum::serve(listener, Router::new().route("/api", get(api))).into_future());
    base
}

#[tokio::test]
async fn a_streamed_movie_plays_from_the_next_release_when_the_kept_one_is_gone() {
    crate::common::keep_progress_of_short_films();
    const NAME: &str = "Test.Movie.2024.1080p.WEB-DL.x264-LITH";
    let seed_dir = tempfile::tempdir().unwrap();
    let video = seed_dir.path().join("sample.mp4");
    if !common::sample_video(&video) {
        return;
    }
    let content = std::fs::read(&video).unwrap();
    let (_seeder, peer, torrent, _) =
        crate::downloads::seed_file(seed_dir.path(), &format!("{NAME}.mp4"), content).await;
    let torrents = crate::downloads::torrent_server(torrent).await;
    let (app, state, _data, _downloads) = crate::downloads::app_with_engine(peer).await;
    let owner = setup_owner(&app).await;
    let feed = feed_of(NAME, format!("{torrents}/t.torrent")).await;
    sqlx::query(
        "INSERT INTO indexers (name, kind, url, caps, created_at) VALUES ('Feed', 'torznab', ?,
            '{\"movie\": [\"q\", \"imdbid\"], \"tv\": [\"q\"], \"search\": [\"q\"]}', '2026-01-01T00:00:00Z')",
    )
    .bind(format!("{feed}/api"))
    .execute(&state.db)
    .await
    .unwrap();
    let (_, library) = create(
        &app,
        &owner,
        json!({ "name": "Stream", "kind": "movies", "source": "indexers", "catalog_lists": false, "catalog_rss": false }),
    )
    .await;
    // A found movie whose kept release has since gone (its link answers 404).
    let movie: i64 = sqlx::query_scalar(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, provider_id, year, metadata_status, added_at)
         VALUES (?, 'movie', 'Test Movie', 'test movie', 'tmdb:1', '1', 2024, 'matched', '2026-01-01T00:00:00Z') RETURNING id",
    )
    .bind(library["id"].as_i64().unwrap())
    .fetch_one(&state.db)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO availability (item_id, state, release_title, download, quality, seeders, checked_at, next_check_at)
         VALUES (?, 'available', 'Test.Movie.2024.720p.HDTV.x264-GONE', ?, 'hdtv-720p', 9,
                 strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), '2099-01-01T00:00:00Z')",
    )
    .bind(movie)
    .bind(format!("{torrents}/gone.torrent"))
    .execute(&state.db)
    .await
    .unwrap();

    let play = |token: &str| {
        let (app, token) = (app.clone(), token.to_owned());
        async move {
            call(
                &app,
                Method::POST,
                &format!("/api/v1/items/{movie}/playback"),
                Some(&token),
                Some(json!({ "capabilities": { "containers": ["mp4", "mov"], "video_codecs": ["h264"], "audio_codecs": ["aac"] } })),
            )
            .await
        }
    };
    let mut events = state.events.subscribe();
    let response = play(&owner).await;
    let status = response.status();
    let session = json(response).await;
    assert_eq!(status, StatusCode::OK, "{session}");
    // Clients watching saw it start: search, the gone release, then the found one.
    let mut steps = Vec::new();
    while let Ok(message) = events.try_recv() {
        let event: Value = serde_json::from_str(&message).unwrap();
        if event["type"] == "item.stream" && event["data"]["item_id"] == movie {
            steps.push(event["data"]["state"].as_str().unwrap().to_owned());
        }
    }
    assert_eq!(
        steps,
        [
            "searching",
            "connecting",
            "connecting",
            "buffering",
            "playing"
        ]
    );
    assert!(session["url"].is_string(), "{session}");
    let streams: Vec<(String, Option<i64>, String)> =
        sqlx::query_as("SELECT purpose, item_id, release_title FROM downloads")
            .fetch_all(&state.db)
            .await
            .unwrap();
    assert_eq!(streams, [("stream".into(), Some(movie), NAME.into())]);

    // Playing again uses the same download; the position is kept on the movie.
    call(
        &app,
        Method::PUT,
        &format!("/api/v1/items/{movie}/progress"),
        Some(&owner),
        Some(json!({ "position": 1.0, "duration": 2.0 })),
    )
    .await;
    assert_eq!(play(&owner).await.status(), StatusCode::OK);
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM downloads")
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(count, 1);
    let item = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/items/{movie}"),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    // A second of it: a look, kept in the history, not as a resume position.
    assert_eq!(item["position"], 0.0);
    let played: f64 = sqlx::query_scalar(
        "SELECT last_position FROM plays WHERE item_id = ? ORDER BY id DESC LIMIT 1",
    )
    .bind(movie)
    .fetch_one(&state.db)
    .await
    .unwrap();
    assert_eq!(played, 1.0);

    // A device that needs it gets the stream converted.
    let converted = call(
        &app,
        Method::POST,
        &format!("/api/v1/items/{movie}/playback"),
        Some(&owner),
        Some(json!({ "capabilities": { "hls": true, "video_codecs": ["h264"], "audio_codecs": ["aac"] } })),
    )
    .await;
    assert_eq!(converted.status(), StatusCode::OK);
    assert_ne!(json(converted).await["method"], "direct");

    // Without access to the library: not found.
    let (_, stranger) = create_user(&app, &owner, "kim", "user").await;
    assert_eq!(play(&stranger).await.status(), StatusCode::NOT_FOUND);

    // Keep a copy: fetched in full, then imported into a folder library.
    let folder = tempfile::tempdir().unwrap();
    let films = common::create_library(&app, &owner, "movies", folder.path()).await;
    sqlx::query(
        "INSERT INTO wanted (library_id, kind, provider, provider_id, title, year, monitor, added_at)
         VALUES (?, 'movie', 'tmdb', '1', 'Test Movie', 2024, 'none', '2026-01-01T00:00:00Z')",
    )
    .bind(films["id"].as_i64().unwrap())
    .execute(&state.db)
    .await
    .unwrap();
    let keep = |library: &Value| {
        let (app, owner) = (app.clone(), owner.clone());
        let body = json!({ "library_id": library["id"] });
        async move {
            call(
                &app,
                Method::POST,
                &format!("/api/v1/items/{movie}/keep"),
                Some(&owner),
                Some(body),
            )
            .await
        }
    };
    // Not into a streaming library, and not by a user.
    assert_eq!(keep(&library).await.status(), StatusCode::BAD_REQUEST);
    let (_, user) = create_user(&app, &owner, "sam", "user").await;
    let forbidden = call(
        &app,
        Method::POST,
        &format!("/api/v1/items/{movie}/keep"),
        Some(&user),
        Some(json!({ "library_id": films["id"] })),
    )
    .await;
    assert_eq!(forbidden.status(), StatusCode::FORBIDDEN);
    let kept = keep(&films).await;
    assert_eq!(kept.status(), StatusCode::OK);
    let download = json(kept).await["id"].as_i64().unwrap();
    let imported = || {
        walk(folder.path())
            .into_iter()
            .any(|p| p.extension().is_some_and(|e| e == "mp4"))
    };
    // Once it finishes it's imported, as the server does on `download.completed`.
    for _ in 0..200 {
        state.torrents.tick().await.unwrap();
        let done: Option<String> =
            sqlx::query_scalar("SELECT completed_at FROM downloads WHERE id = ?")
                .bind(download)
                .fetch_one(&state.db)
                .await
                .unwrap();
        if done.is_some() {
            state.monitor.request(
                &state,
                lithium_server::acquire::monitor::Job::Import(download),
            );
            state.monitor.wait_idle().await;
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    assert!(
        imported(),
        "the kept movie was imported into the folder library"
    );
    let purpose: String = sqlx::query_scalar("SELECT purpose FROM downloads")
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(purpose, "download");
    // The streaming library keeps the title.
    let again = play(&owner).await;
    let status = again.status();
    let body = json(again).await;
    assert_eq!(status, StatusCode::OK, "{body}");
}

/// Every file under `dir`.
fn walk(dir: &std::path::Path) -> Vec<std::path::PathBuf> {
    let mut out = Vec::new();
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = entry.path();
        if path.is_dir() {
            out.extend(walk(&path));
        } else {
            out.push(path);
        }
    }
    out
}

#[tokio::test]
async fn idle_streams_leave_the_cache() {
    let (app, state, _data, _downloads) =
        crate::downloads::app_with_engine("127.0.0.1:9".parse().unwrap()).await;
    let owner = setup_owner(&app).await;
    let settings = json(
        call(
            &app,
            Method::GET,
            "/api/v1/settings/downloads",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(
        (
            settings["stream_cache_days"].clone(),
            settings["stream_cache_gb"].clone()
        ),
        (json!(3), json!(50))
    );
    let response = call(
        &app,
        Method::PUT,
        "/api/v1/settings/downloads",
        Some(&owner),
        Some(json!({ "stream_cache_days": 0 })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);

    // Streams played 5 days ago, an hour ago, and one still seeding; and an ordinary download.
    for (n, purpose, state_of, played) in [
        (1, "stream", "paused", "-5 days"),
        (2, "stream", "paused", "-1 hours"),
        (3, "stream", "seeding", "-5 days"),
        (4, "download", "completed", "-5 days"),
    ] {
        sqlx::query(
            "INSERT INTO downloads (info_hash, name, source, state, purpose, last_played_at, added_at)
             VALUES (?, ?, 'magnet:?', ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?), '2026-01-01T00:00:00Z')",
        )
        .bind(format!("{n:040}"))
        .bind(format!("D{n}"))
        .bind(state_of)
        .bind(purpose)
        .bind(played)
        .execute(&state.db)
        .await
        .unwrap();
    }
    let removed = lithium_server::acquire::stream_cache::clean(&state)
        .await
        .unwrap();
    assert_eq!(removed, 1);
    let left: Vec<String> = sqlx::query_scalar("SELECT name FROM downloads ORDER BY name")
        .fetch_all(&state.db)
        .await
        .unwrap();
    assert_eq!(left, ["D2", "D3", "D4"]);
}

#[tokio::test]
async fn a_streaming_library_searches_only_its_indexers() {
    let data = tempfile::tempdir().unwrap();
    let state = AppState::open_with(data.path(), providers().await)
        .await
        .unwrap();
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    call(
        &app,
        Method::PUT,
        "/api/v1/settings/metadata",
        Some(&owner),
        Some(json!({ "tmdb_api_key": "test-key" })),
    )
    .await;
    // Feed A has nothing for The Matrix; feed B lists it.
    let feed_a = torznab(&["Breaking.Bad.S02E03.1080p.WEB-DL.x264-GRP"]).await;
    // (The helper numbers info hashes by position: B's Matrix gets its own.)
    let feed_b = torznab(&[
        "Unrelated.Release.2001-X",
        "The.Matrix.1999.1080p.BluRay.x264-GRP",
    ])
    .await;
    let mut ids = Vec::new();
    for (name, url) in [("A", feed_a), ("B", feed_b)] {
        let added = json(
            call(
                &app,
                Method::POST,
                "/api/v1/indexers",
                Some(&owner),
                Some(json!({ "name": name, "kind": "torznab", "url": url })),
            )
            .await,
        )
        .await;
        ids.push(added["id"].as_i64().unwrap());
    }
    let (a, b) = (ids[0], ids[1]);

    // The choice: all by default, a list, an unknown id refused; folder libraries choose too.
    let movies = |name: &str, only: Value| json!({ "name": name, "kind": "movies", "source": "indexers", "catalog_lists": false, "indexer_ids": only });
    let (status, everywhere) = create(&app, &owner, movies("Everywhere", Value::Null)).await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(everywhere["indexer_ids"], Value::Null);
    let (_, only_a) = create(&app, &owner, movies("Only A", json!([a]))).await;
    assert_eq!(only_a["indexer_ids"], json!([a]));
    let (status, _) = create(&app, &owner, movies("Nowhere", json!([999]))).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let folder = tempfile::tempdir().unwrap();
    let (status, files) = create(&app, &owner, json!({ "name": "Files", "kind": "movies", "folders": [folder.path()], "indexer_ids": [a] })).await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(files["indexer_ids"], json!([a]));
    let uri = format!("/api/v1/libraries/{}", everywhere["id"]);
    let r = call(
        &app,
        Method::PATCH,
        &uri,
        Some(&owner),
        Some(json!({ "indexer_ids": [999] })),
    )
    .await;
    assert_eq!(r.status(), StatusCode::BAD_REQUEST);

    // RSS: B's release adds The Matrix to the library on every indexer, not to the one on A.
    lithium_server::acquire::monitor::rss(&state).await.unwrap();
    assert_eq!(refs(&state, &everywhere).await, ["tmdb:603"]);
    assert!(refs(&state, &only_a).await.is_empty());

    // Availability: the same title, searched on A only, isn't found there.
    let add = json!({ "provider": "tmdb", "id": "603" });
    let on_a = json(
        call(
            &app,
            Method::POST,
            &format!("/api/v1/libraries/{}/titles", only_a["id"]),
            Some(&owner),
            Some(add),
        )
        .await,
    )
    .await;
    state.metadata.wait_idle().await;
    state.availability.request(&state);
    state.availability.wait_idle().await;
    let state_of = |id: i64| {
        let db = state.db.clone();
        async move {
            sqlx::query_as::<_, (String, i64)>(
                "SELECT state, misses FROM availability WHERE item_id = ?",
            )
            .bind(id)
            .fetch_one(&db)
            .await
            .unwrap()
        }
    };
    let on_everywhere: i64 =
        sqlx::query_scalar("SELECT id FROM items WHERE library_id = ? AND parent_id IS NULL")
            .bind(everywhere["id"].as_i64().unwrap())
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert_eq!(state_of(on_everywhere).await.0, "available");
    let id = on_a["id"].as_i64().unwrap();
    let (found, misses) = state_of(id).await;
    assert_eq!((found.as_str(), misses), ("unavailable", 1));

    // A removed indexer leaves the list; with nothing to search, the title waits without a miss.
    let r = call(
        &app,
        Method::DELETE,
        &format!("/api/v1/indexers/{a}"),
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(r.status(), StatusCode::NO_CONTENT);
    let library = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/libraries/{}", only_a["id"]),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(library["indexer_ids"], json!([]));
    sqlx::query("UPDATE availability SET next_check_at = '2000-01-01T00:00:00Z' WHERE item_id = ?")
        .bind(id)
        .execute(&state.db)
        .await
        .unwrap();
    state.availability.request(&state);
    state.availability.wait_idle().await;
    assert_eq!(state_of(id).await.1, 1, "no indexer to search: not a miss");
    let _ = b;
}

#[tokio::test]
async fn an_indexer_without_streaming_is_never_streamed_from() {
    let data = tempfile::tempdir().unwrap();
    let state = AppState::open_with(data.path(), providers().await)
        .await
        .unwrap();
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    call(
        &app,
        Method::PUT,
        "/api/v1/settings/metadata",
        Some(&owner),
        Some(json!({ "tmdb_api_key": "test-key" })),
    )
    .await;
    let add = |name: &str, url: String| {
        let app = app.clone();
        let owner = owner.clone();
        let body = json!({ "name": name, "kind": "torznab", "url": url });
        async move {
            json(
                call(
                    &app,
                    Method::POST,
                    "/api/v1/indexers",
                    Some(&owner),
                    Some(body),
                )
                .await,
            )
            .await
        }
    };
    let set_streaming = |id: &Value, allow: bool| {
        let (app, owner, uri) = (app.clone(), owner.clone(), format!("/api/v1/indexers/{id}"));
        async move {
            let r = call(
                &app,
                Method::PATCH,
                &uri,
                Some(&owner),
                Some(json!({ "allow_streaming": allow })),
            )
            .await;
            assert_eq!(r.status(), StatusCode::OK);
            json(r).await
        }
    };
    let movies =
        json!({ "name": "Stream", "kind": "movies", "source": "indexers", "catalog_lists": false });

    // A feed allows streaming by default; with none that does, no streaming library.
    let b = add(
        "B",
        torznab(&["The.Matrix.1999.1080p.BluRay.x264-GRP"]).await,
    )
    .await;
    assert_eq!(b["allow_streaming"], true);
    assert_eq!(
        set_streaming(&b["id"], false).await["allow_streaming"],
        false
    );
    let (status, _) = create(&app, &owner, movies.clone()).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    set_streaming(&b["id"], true).await;
    add(
        "A",
        torznab(&["Breaking.Bad.S02E03.1080p.WEB-DL.x264-GRP"]).await,
    )
    .await;
    let (status, library) = create(&app, &owner, movies).await;
    assert_eq!(status, StatusCode::CREATED);

    // B has the release: the title is available from it.
    let title = json(
        call(
            &app,
            Method::POST,
            &format!("/api/v1/libraries/{}/titles", library["id"]),
            Some(&owner),
            Some(json!({ "provider": "tmdb", "id": "603" })),
        )
        .await,
    )
    .await;
    let id = title["id"].as_i64().unwrap();
    state.metadata.wait_idle().await;
    state.availability.request(&state);
    state.availability.wait_idle().await;
    let state_of = || {
        let db = state.db.clone();
        async move {
            sqlx::query_scalar::<_, String>("SELECT state FROM availability WHERE item_id = ?")
                .bind(id)
                .fetch_one(&db)
                .await
                .unwrap()
        }
    };
    assert_eq!(state_of().await, "available");

    // B stops allowing streaming: the title looks again, on A only, and finds nothing.
    set_streaming(&b["id"], false).await;
    state.availability.wait_idle().await;
    assert_eq!(state_of().await, "unavailable");

    // A download from B can't play until it has downloaded.
    let download: i64 = sqlx::query_scalar(
        "INSERT INTO downloads (info_hash, name, source, indexer_id, state, added_at)
         VALUES ('aa', 'The Matrix', 'magnet:?xt=urn:btih:aa', ?, 'downloading', '2026-01-01T00:00:00Z')
         RETURNING id",
    )
    .bind(b["id"].as_i64())
    .fetch_one(&state.db)
    .await
    .unwrap();
    let r = call(
        &app,
        Method::POST,
        &format!("/api/v1/downloads/{download}/playback"),
        Some(&owner),
        Some(json!({ "capabilities": {} })),
    )
    .await;
    assert_eq!(r.status(), StatusCode::CONFLICT);
    assert!(
        json(r).await["detail"]
            .as_str()
            .unwrap()
            .contains("doesn't allow streaming")
    );
}

#[tokio::test]
async fn a_stream_with_its_own_copy_is_no_stream_to_its_viewer() {
    let data = tempfile::tempdir().unwrap();
    let state = AppState::open_with(data.path(), providers().await)
        .await
        .unwrap();
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    call(
        &app,
        Method::PUT,
        "/api/v1/settings/metadata",
        Some(&owner),
        Some(json!({ "tmdb_api_key": "test-key" })),
    )
    .await;
    let feed = torznab(&["The.Matrix.1999.1080p.BluRay.x264-GRP"]).await;
    call(
        &app,
        Method::POST,
        "/api/v1/indexers",
        Some(&owner),
        Some(json!({ "name": "Feed", "kind": "torznab", "url": feed })),
    )
    .await;
    let (_, stream) = create(&app, &owner, json!({ "name": "Stream", "kind": "movies", "source": "indexers", "catalog_lists": false, "catalog_rss": false })).await;
    let added = json(
        call(
            &app,
            Method::POST,
            &format!("/api/v1/libraries/{}/titles", stream["id"]),
            Some(&owner),
            Some(json!({ "provider": "tmdb", "id": "603" })),
        )
        .await,
    )
    .await;
    state.metadata.wait_idle().await;
    state.availability.request(&state);
    state.availability.wait_idle().await;
    let id = added["id"].as_i64().unwrap();
    let stream_state = |token: String| {
        let app = app.clone();
        async move {
            json(
                call(
                    &app,
                    Method::GET,
                    &format!("/api/v1/items/{id}"),
                    Some(&token),
                    None,
                )
                .await,
            )
            .await["stream_state"]
                .clone()
        }
    };
    assert_eq!(stream_state(owner.clone()).await, "available");

    // The owner's own copy, in a folder library: the stream isn't the only way any more.
    let folder = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(folder.path().join("The Matrix (1999)")).unwrap();
    std::fs::write(
        folder
            .path()
            .join("The Matrix (1999)/The Matrix (1999).mkv"),
        b"x",
    )
    .unwrap();
    let local = common::create_library(&app, &owner, "movies", folder.path()).await;
    let local_id = local["id"].as_i64().unwrap();
    state.scanner.wait_idle(local_id).await;
    sqlx::query("UPDATE items SET external_ids = '{\"tmdb\":\"603\"}' WHERE library_id = ? AND parent_id IS NULL")
        .bind(local_id)
        .execute(&state.db)
        .await
        .unwrap();
    assert_eq!(
        stream_state(owner.clone()).await,
        Value::Null,
        "the owner has their own copy"
    );

    // Someone who can't see that library: still only the stream.
    let (sam_id, sam) = common::create_user(&app, &owner, "sam", "user").await;
    call(
        &app,
        Method::PUT,
        &format!("/api/v1/libraries/{}/access", stream["id"]),
        Some(&owner),
        Some(json!({ "user_ids": [sam_id] })),
    )
    .await;
    assert_eq!(stream_state(sam).await, "available");
}
