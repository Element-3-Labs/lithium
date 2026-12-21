//! Connections to other media apps: keys kept secret, tests, Plex's sync, and importing the
//! *arr apps' monitored titles once (stub Radarr, Sonarr and Lidarr servers).

use crate::common;

use axum::Router;
use axum::http::{HeaderMap, Method, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use common::{call, json, setup_owner};
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};

/// A Radarr, Sonarr (v3) and Lidarr (v1) stub answering with key "secret": profiles, movies,
/// series and artists.
async fn arr(movies: Value, series: Value, artists: Value) -> String {
    let guarded = |body: Value| {
        move |headers: HeaderMap| {
            let body = body.clone();
            async move {
                if headers.get("x-api-key").and_then(|v| v.to_str().ok()) != Some("secret") {
                    return StatusCode::UNAUTHORIZED.into_response();
                }
                axum::Json(body).into_response()
            }
        }
    };
    let profiles = json!([{ "id": 4, "name": "1080p" }, { "id": 7, "name": "Mine" }]);
    let app = Router::new()
        .route(
            "/api/v3/system/status",
            get(guarded(json!({ "appName": "Radarr", "version": "5.9.1" }))),
        )
        .route("/api/v3/qualityprofile", get(guarded(profiles.clone())))
        .route("/api/v1/qualityprofile", get(guarded(profiles)))
        .route("/api/v3/movie", get(guarded(movies)))
        .route("/api/v3/series", get(guarded(series)))
        .route("/api/v1/artist", get(guarded(artists)))
        .route(
            "/ai/v1/messages",
            axum::routing::post(|axum::Json(body): axum::Json<Value>| async move {
                let content = &body["messages"][0]["content"];
                let text = content.as_str().or(content[0]["text"].as_str()).unwrap();
                let facts: Value = serde_json::from_str(text).unwrap();
                let docs = facts["libraries"].as_array().unwrap().iter().find(|l| l["name"] == "Docs").unwrap()["id"].clone();
                let mut choices: Vec<Value> = facts["titles"].as_array().unwrap().iter().map(|t| json!({ "key": t["key"], "library_id": docs })).collect();
                choices.push(json!({ "key": 999, "library_id": docs }));
                let answer = json!({ "choices": choices }).to_string();
                axum::Json(json!({ "stop_reason": "end_turn", "content": [{ "type": "text", "text": answer }], "usage": { "input_tokens": 10, "output_tokens": 5 } }))
            }),
        );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(axum::serve(listener, app).into_future());
    url
}

async fn post(app: &Router, token: &str, path: &str, body: Value) -> (StatusCode, Value) {
    let response = call(app, Method::POST, path, Some(token), Some(body)).await;
    let status = response.status();
    (status, json(response).await)
}

#[tokio::test]
async fn the_arr_apps_are_imported_once_monitored_or_wanted() {
    let data = tempfile::tempdir().unwrap();
    let state = AppState::open_with(data.path(), crate::streaming::providers().await)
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
    let dirs = [(); 3].map(|_| tempfile::tempdir().unwrap());
    let mut libraries = Vec::new();
    for (kind, dir) in ["movies", "shows", "music"].iter().zip(&dirs) {
        libraries.push(
            common::create_library(&app, &owner, kind, dir.path()).await["id"]
                .as_i64()
                .unwrap(),
        );
    }
    let [movies, shows, music] = libraries[..] else {
        unreachable!()
    };
    // Their first scans (of empty folders) would remove the items put in below.
    for library in [movies, shows, music] {
        state.scanner.wait_idle(library).await;
    }
    let matrix: i64 = sqlx::query_scalar(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at, external_ids)
         VALUES (?, 'movie', 'The Matrix', 'Matrix', 'movie:matrix', '2026-01-01T00:00:00Z', '{\"tmdb\":\"603\"}') RETURNING id",
    )
    .bind(movies)
    .fetch_one(&state.db)
    .await
    .unwrap();

    sqlx::query("UPDATE items SET genres = '[\"Action\",\"Science Fiction\"]' WHERE id = ?")
        .bind(matrix)
        .execute(&state.db)
        .await
        .unwrap();
    let docs: i64 = sqlx::query_scalar("INSERT INTO libraries (name, kind, created_at, last_scan_at) VALUES ('Docs', 'movies', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z') RETURNING id")
        .fetch_one(&state.db)
        .await
        .unwrap();
    // Libraries made here aren't scanned, and matched titles aren't looked up again: they stay put.
    let action: i64 = sqlx::query_scalar("INSERT INTO libraries (name, kind, created_at, last_scan_at) VALUES ('Action', 'movies', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z') RETURNING id")
        .fetch_one(&state.db)
        .await
        .unwrap();
    for (library, title, genres) in [
        (docs, "Planet Earth", "Documentary"),
        (action, "Heat", "Action"),
    ] {
        sqlx::query(
            "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at, external_ids, genres, metadata_status, details_status)
             VALUES (?, 'movie', ?, ?, ?, '2026-01-01T00:00:00Z', '{}', json_array(?), 'matched', 'done')",
        )
        .bind(library)
        .bind(title)
        .bind(title)
        .bind(format!("movie:{title}"))
        .bind(genres)
        .execute(&state.db)
        .await
        .unwrap();
    }
    // A streaming library's copy of Elsewhere doesn't make it "in a library".
    let stream: i64 = sqlx::query_scalar("INSERT INTO libraries (name, kind, source, created_at) VALUES ('Stream', 'movies', 'indexers', '2026-01-01T00:00:00Z') RETURNING id")
        .fetch_one(&state.db)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at, external_ids)
         VALUES (?, 'movie', 'Elsewhere', 'Elsewhere', 'movie:elsewhere', '2026-01-01T00:00:00Z', '{\"tmdb\":\"777\"}')",
    )
    .bind(stream)
    .execute(&state.db)
    .await
    .unwrap();

    let url = arr(
        json!([
            { "id": 1, "title": "The Matrix", "year": 1999, "tmdbId": 603, "monitored": true, "hasFile": true, "qualityProfileId": 4,
              "images": [{ "coverType": "poster", "remoteUrl": "https://img/matrix.jpg" }] },
            { "id": 2, "title": "Unknown", "year": 2020, "tmdbId": 424242, "monitored": true, "hasFile": false, "qualityProfileId": 7, "genres": ["Documentary"] },
            { "id": 3, "title": "Ignored", "year": 2001, "tmdbId": 604, "monitored": false },
            { "id": 4, "title": "Elsewhere", "year": 2010, "tmdbId": 777, "monitored": true, "hasFile": true },
            { "id": 6, "title": "Plain", "year": 2011, "tmdbId": 778, "monitored": true, "hasFile": false, "genres": ["Action"] },
        ]),
        json!([{ "id": 9, "title": "Breaking Bad", "tvdbId": 81189, "monitored": true, "qualityProfileId": 7,
                 "statistics": { "episodeFileCount": 0 },
                 "seasons": [{ "seasonNumber": 1, "monitored": false }] }]),
        json!([{ "id": 5, "artistName": "Sia", "foreignArtistId": "a-sia", "monitored": true,
                 "statistics": { "trackFileCount": 0 } }]),
    )
    .await;

    // A wrong key: the test says so; the right one: the app and its version. The key never comes back.
    let (status, radarr) = post(
        &app,
        &owner,
        "/api/v1/integrations",
        json!({ "kind": "radarr", "url": format!("{url}/"), "secret": "wrong" }),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(radarr["secret_set"], true);
    assert!(radarr.get("secret").is_none());
    assert_eq!(radarr["url"], url, "no trailing slash");
    let id = radarr["id"].as_i64().unwrap();
    let (_, test) = post(
        &app,
        &owner,
        &format!("/api/v1/integrations/{id}/test"),
        json!(null),
    )
    .await;
    assert_eq!(test["error"], "it refused the API key");
    call(
        &app,
        Method::PATCH,
        &format!("/api/v1/integrations/{id}"),
        Some(&owner),
        Some(json!({ "secret": "secret" })),
    )
    .await;
    let (_, test) = post(
        &app,
        &owner,
        &format!("/api/v1/integrations/{id}/test"),
        json!(null),
    )
    .await;
    assert_eq!(test["app"], "Radarr 5.9.1");

    // It doesn't sync: it imports.
    let (status, _) = post(
        &app,
        &owner,
        &format!("/api/v1/integrations/{id}/sync"),
        json!(null),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // The list: in a library (monitor), no files (want), files but in no library (elsewhere).
    let list_path = format!("/api/v1/integrations/{id}/import");
    let list = json(call(&app, Method::GET, &list_path, Some(&owner), None).await).await;
    let states: Vec<(i64, &str)> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|r| (r["key"].as_i64().unwrap(), r["state"].as_str().unwrap()))
        .collect();
    assert_eq!(
        states,
        [(1, "monitor"), (2, "want"), (4, "elsewhere"), (6, "want")],
        "{list}"
    );
    // Each wanted title's likeliest library, by its genres.
    assert_eq!(list[1]["suggested_library_id"], docs);
    assert_eq!(list[3]["suggested_library_id"], action);
    assert_eq!(list[0]["suggested_library_id"], Value::Null);

    // An AI model places them instead (this one puts everything in Docs, and a key not asked about).
    let model = json(call(&app, Method::POST, "/api/v1/models", Some(&owner),
        Some(json!({ "name": "AI", "kind": "anthropic", "endpoint": format!("{url}/ai"), "model": "m", "api_key": "k" }))).await).await;
    let (status, placed) = post(
        &app,
        &owner,
        &format!("{list_path}/placement"),
        json!({ "model_id": model["id"] }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{placed}");
    assert_eq!(
        placed,
        json!([{ "key": 2, "library_id": docs }, { "key": 6, "library_id": docs }])
    );
    assert_eq!(list[0]["item_id"], matrix);
    assert_eq!(list[0]["library_id"], movies);
    assert_eq!(list[0]["poster"], "https://img/matrix.jpg");

    // A wanted title needs a library.
    let (status, _) = post(&app, &owner, &list_path, json!({ "items": [{ "key": 2 }] })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // Import: The Matrix is monitored in its library (profile by name), Unknown isn't at TMDB.
    let (status, result) = post(&app, &owner, &list_path,
        json!({ "items": [{ "key": 1 }, { "key": 2, "library_id": movies }, { "key": 4, "library_id": movies }] })).await;
    assert_eq!(status, StatusCode::OK, "{result}");
    assert_eq!(
        result["counts"],
        json!({ "monitored": 1, "unmatched": 1, "skipped": 1 }),
        "{result}"
    );
    assert_eq!(result["unmatched"], json!(["Unknown (2020)"]));
    let wanted: (String, i64, String, Option<String>) = sqlx::query_as(
        "SELECT w.title, w.library_id, w.monitor, p.name FROM wanted w LEFT JOIN quality_profiles p ON p.id = w.quality_profile_id WHERE w.kind = 'movie'",
    )
    .fetch_one(&state.db)
    .await
    .unwrap();
    assert_eq!(
        wanted,
        (
            "The Matrix".into(),
            movies,
            "all".into(),
            Some("1080p".into())
        )
    );
    let list = json(call(&app, Method::GET, &list_path, Some(&owner), None).await).await;
    assert_eq!(list[0]["state"], "monitored");

    // Sonarr: the show isn't in a library; a movie library is refused, the shows one takes it,
    // with its unmonitored season off.
    let (_, sonarr) = post(
        &app,
        &owner,
        "/api/v1/integrations",
        json!({ "kind": "sonarr", "url": url, "secret": "secret" }),
    )
    .await;
    let sonarr_path = format!("/api/v1/integrations/{}/import", sonarr["id"]);
    let list = json(call(&app, Method::GET, &sonarr_path, Some(&owner), None).await).await;
    assert_eq!(list[0]["state"], "want", "{list}");
    let (status, _) = post(
        &app,
        &owner,
        &sonarr_path,
        json!({ "items": [{ "key": 9, "library_id": movies }] }),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (_, result) = post(
        &app,
        &owner,
        &sonarr_path,
        json!({ "items": [{ "key": 9, "library_id": shows }] }),
    )
    .await;
    assert_eq!(result["counts"], json!({ "added": 1 }), "{result}");
    let monitored: Vec<(i64, bool)> = sqlx::query_as(
        "SELECT e.season, e.monitored FROM wanted_episodes e JOIN wanted w ON w.id = e.wanted_id WHERE w.kind = 'show' AND e.season = 1",
    )
    .fetch_all(&state.db)
    .await
    .unwrap();
    assert!(
        !monitored.is_empty() && monitored.iter().all(|(_, on)| !on),
        "{monitored:?}"
    );

    // Lidarr: the artist is followed, for all their albums.
    let (_, lidarr) = post(
        &app,
        &owner,
        "/api/v1/integrations",
        json!({ "kind": "lidarr", "url": url, "secret": "secret" }),
    )
    .await;
    let lidarr_path = format!("/api/v1/integrations/{}/import", lidarr["id"]);
    let (_, result) = post(
        &app,
        &owner,
        &lidarr_path,
        json!({ "items": [{ "key": 5, "library_id": music }] }),
    )
    .await;
    assert_eq!(result["counts"], json!({ "monitored": 1 }), "{result}");
    let followed: (String, i64, String) = sqlx::query_as(
        "SELECT name, library_id, monitor FROM monitored_artists WHERE mbid = 'a-sia'",
    )
    .fetch_one(&state.db)
    .await
    .unwrap();
    assert_eq!(followed, ("Sia".into(), music, "all".into()));

    // Override with Sonarr: a wanted show it doesn't follow goes, its own come back (season 1
    // still off), nothing is searched.
    sqlx::query("INSERT INTO wanted (library_id, kind, provider, provider_id, title, added_at) VALUES (?, 'show', 'tvmaze', '4242', 'Lost', '2026-01-01T00:00:00Z')")
        .bind(shows)
        .execute(&state.db)
        .await
        .unwrap();
    let sonarr_id = sonarr["id"].as_i64().unwrap();
    let override_path = format!("/api/v1/integrations/{sonarr_id}/override");
    let plan = json(call(&app, Method::GET, &override_path, Some(&owner), None).await).await;
    assert_eq!(plan["wanted"], 2, "{plan}");
    let (status, _) = post(&app, &owner, &override_path, json!({ "confirm": "Radarr" })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, card) = post(&app, &owner, &override_path, json!({ "confirm": "Sonarr" })).await;
    assert_eq!(status, StatusCode::OK, "{card}");
    assert_eq!(
        card["last_result"]["counts"],
        json!({ "added": 1 }),
        "{card}"
    );
    let shows_wanted: Vec<String> =
        sqlx::query_scalar("SELECT title FROM wanted WHERE kind = 'show'")
            .fetch_all(&state.db)
            .await
            .unwrap();
    assert_eq!(shows_wanted, ["Breaking Bad"]);
    let season_one: Vec<bool> = sqlx::query_scalar(
        "SELECT e.monitored FROM wanted_episodes e JOIN wanted w ON w.id = e.wanted_id WHERE w.kind = 'show' AND e.season = 1",
    )
    .fetch_all(&state.db)
    .await
    .unwrap();
    assert!(
        !season_one.is_empty() && season_one.iter().all(|on| !on),
        "{season_one:?}"
    );
    let grabbed: i64 = sqlx::query_scalar("SELECT count(*) FROM downloads")
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(grabbed, 0, "nothing searched");
    // Movies stay: only Sonarr's kind was replaced.
    let movies_wanted: i64 = sqlx::query_scalar("SELECT count(*) FROM wanted WHERE kind = 'movie'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(movies_wanted, 1);

    // A person who isn't an admin sees nothing of it.
    let (_, sam) = common::create_user(&app, &owner, "sam", "user").await;
    let refused = call(&app, Method::GET, "/api/v1/integrations", Some(&sam), None).await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);
    let refused = call(&app, Method::GET, &list_path, Some(&sam), None).await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);
    let (status, _) = post(&app, &sam, &override_path, json!({ "confirm": "Sonarr" })).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

/// plex.tv and a Plex server as far as the sync reads them: Owner and Sam in a Plex Home; a movie
/// library (The Matrix, and a film Lithium doesn't have) and a show library (one episode).
async fn plex() -> String {
    use axum::extract::RawQuery;
    use axum::routing::post;
    fn token(headers: &HeaderMap) -> String {
        headers
            .get("x-plex-token")
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default()
            .to_owned()
    }
    let metadata = |items: Value| axum::Json(json!({ "MediaContainer": { "Metadata": items } }));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let here = url.clone();
    let app = Router::new()
        // A person signing in (pin 7), whose account opens Den: shared with them, with its own token.
        .route("/api/v2/pins", post(|| async { axum::Json(json!({ "id": 7, "code": "ABCD" })) }))
        .route("/api/v2/pins/7", get(|| async { axum::Json(json!({ "authToken": "den-account" })) }))
        .route("/api/v2/resources", get(move || async move {
            axum::Json(json!([{ "provides": "server", "clientIdentifier": "srv-den", "name": "Den", "owned": false,
                "accessToken": "den-token", "connections": [{ "uri": here, "local": true }] }]))
        }))
        .route("/identity", get(|| async { axum::Json(json!({})) }))
        .route("/api/v2/user", get(|| async { axum::Json(json!({ "uuid": "u-owner", "username": "owner" })) }))
        .route("/api/v2/home/users", get(|| async {
            axum::Json(json!({ "users": [{ "uuid": "u-owner", "title": "Owner", "admin": true }, { "uuid": "u-sam", "title": "Sam", "admin": false }] }))
        }))
        .route("/api/v2/home/users/u-sam/switch", post(|| async { axum::Json(json!({ "authToken": "sam-token" })) }))
        .route("/library/sections", get(move || async move {
            axum::Json(json!({ "MediaContainer": { "Directory": [{ "key": "1", "type": "movie", "title": "Films" }, { "key": "2", "type": "show", "title": "Series" }] } }))
        }))
        .route("/library/sections/1/all", get(move |headers: HeaderMap| async move {
            if token(&headers) == "sam-token" {
                metadata(json!([{ "ratingKey": "m603", "title": "The Matrix", "year": 1999, "Guid": [{ "id": "tmdb://603" }],
                    "viewOffset": 600000, "duration": 8160000, "lastViewedAt": 1767348000 }]))
            } else {
                metadata(json!([
                    { "ratingKey": "m603", "title": "The Matrix", "year": 1999, "Guid": [{ "id": "tmdb://603" }], "viewCount": 2,
                      "duration": 8160000, "lastViewedAt": 1767261600, "userRating": 9.0 },
                    { "ratingKey": "m999", "title": "Nowhere", "year": 2020, "guid": "plex://movie/abc" },
                ]))
            }
        }))
        .route("/library/sections/2/all", get(move |RawQuery(q): RawQuery| async move {
            if q.unwrap_or_default().contains("type=2") {
                metadata(json!([{ "ratingKey": "s1", "title": "Breaking Bad", "Guid": [{ "id": "tvdb://81189" }] }]))
            } else {
                metadata(json!([{ "ratingKey": "e1", "title": "Pilot", "grandparentRatingKey": "s1", "grandparentTitle": "Breaking Bad",
                    "parentIndex": 1, "index": 1, "viewCount": 1, "duration": 3480000, "lastViewedAt": 1767261600 }]))
            }
        }))
        .route("/library/sections/{key}/collections", get(move || async move { metadata(json!([])) }))
        .route("/accounts", get(|| async { axum::Json(json!({ "MediaContainer": { "Account": [{ "id": 1, "name": "Owner" }, { "id": 2, "name": "Sam" }] } })) }))
        .route("/status/sessions/history/all", get(move || async move {
            metadata(json!([{ "historyKey": "h1", "ratingKey": "m603", "viewedAt": 1767261600, "accountID": 1 }]))
        }))
        .route("/playlists", get(move |headers: HeaderMap| async move {
            if token(&headers) == "sam-token" { metadata(json!([])) } else { metadata(json!([{ "ratingKey": "p1", "title": "Road trip", "leafCount": 2 }])) }
        }))
        .route("/playlists/p1/items", get(move || async move { metadata(json!([{ "ratingKey": "m603" }, { "ratingKey": "m999" }])) }));
    tokio::spawn(axum::serve(listener, app).into_future());
    url
}

#[tokio::test]
async fn plex_brings_each_persons_state_history_playlists_and_ratings() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (sam, _) = common::create_user(&app, &owner, "sam", "user").await;
    let owner_id: i64 = sqlx::query_scalar("SELECT id FROM users WHERE username = 'owner'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let dir = tempfile::tempdir().unwrap();
    let library = common::create_library(&app, &owner, "movies", dir.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let insert = |kind: &'static str,
                  title: &'static str,
                  parent: Option<i64>,
                  index: Option<i64>,
                  ids: Value| {
        let db = state.db.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO items (library_id, parent_id, kind, title, sort_title, year, index_number, match_key, added_at, external_ids)
                 VALUES (?, ?, ?, ?, lower(?), 1999, ?, ?, '2026-01-01T00:00:00Z', ?) RETURNING id",
            )
            .bind(library)
            .bind(parent)
            .bind(kind)
            .bind(title)
            .bind(title)
            .bind(index)
            .bind(format!("{kind}:{title}"))
            .bind(ids.to_string())
            .fetch_one(&db)
            .await
            .unwrap()
        }
    };
    let matrix = insert("movie", "The Matrix", None, None, json!({ "tmdb": "603" })).await;
    let show = insert(
        "show",
        "Breaking Bad",
        None,
        None,
        json!({ "thetvdb": "81189" }),
    )
    .await;
    let season = insert("season", "Season 1", Some(show), Some(1), json!({})).await;
    let pilot = insert("episode", "Pilot", Some(season), Some(1), json!({})).await;
    // Sam sees the library (Plex's state for titles a person can't see stays out).
    let given = call(
        &app,
        Method::PUT,
        &format!("/api/v1/users/{sam}/libraries"),
        Some(&owner),
        Some(json!({ "library_ids": [library] })),
    )
    .await;
    assert_eq!(given.status(), StatusCode::OK);

    let url = plex().await;
    // A library choice saved by an earlier version ("sections") is ignored: the shows of library 2 come too.
    let created = json(call(&app, Method::POST, "/api/v1/integrations", Some(&owner),
        Some(json!({ "kind": "plex", "url": url, "secret": "owner-token", "options": { "plex_tv": url, "sections": ["1"] } }))).await).await;
    let id = created["id"].as_i64().unwrap();

    // The Plex Home's people, mapped to the accounts of the same name.
    let people = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/integrations/{id}/people"),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(
        people,
        json!([
            { "external_id": "u-owner", "external_name": "Owner", "user_id": owner_id, "secret_set": false },
            { "external_id": "u-sam", "external_name": "Sam", "user_id": sam, "secret_set": false },
        ])
    );

    let sync = || {
        let (app, owner) = (app.clone(), owner.clone());
        async move {
            call(
                &app,
                Method::POST,
                &format!("/api/v1/integrations/{id}/sync"),
                Some(&owner),
                None,
            )
            .await;
        }
    };
    sync().await;
    state.connections.wait_idle().await;
    let card = json(
        call(
            &app,
            Method::GET,
            "/api/v1/integrations",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert!(card[0]["last_error"].is_null(), "{card}");
    assert_eq!(
        card[0]["last_result"]["unmatched"],
        json!(["Nowhere (2020)"]),
        "{card}"
    );

    let state_of = |user: i64, item: i64| {
        let db = state.db.clone();
        async move {
            sqlx::query_as::<_, (bool, f64, i64, String)>(
                "SELECT watched, position, play_count, last_played_at FROM user_item_state WHERE user_id = ? AND item_id = ?",
            )
            .bind(user)
            .bind(item)
            .fetch_one(&db)
            .await
            .unwrap()
        }
    };
    // The owner watched the movie twice and the pilot; Sam stopped the movie at 10 minutes.
    assert_eq!(
        state_of(owner_id, matrix).await,
        (true, 0.0, 2, "2026-01-01T10:00:00Z".into())
    );
    assert!(state_of(owner_id, pilot).await.0);
    assert_eq!(state_of(sam, matrix).await.1, 600.0);
    // History at its date, a rating, a playlist "From Plex" with what Lithium has.
    let play: String =
        sqlx::query_scalar("SELECT updated_at FROM plays WHERE user_id = ? AND item_id = ?")
            .bind(owner_id)
            .bind(matrix)
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert_eq!(play, "2026-01-01T10:00:00Z");
    let rating: f64 =
        sqlx::query_scalar("SELECT rating FROM user_ratings WHERE user_id = ? AND item_id = ?")
            .bind(owner_id)
            .bind(matrix)
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert_eq!(rating, 9.0);
    let playlist: (String, i64) = sqlx::query_as(
        "SELECT p.name, (SELECT count(*) FROM playlist_items i WHERE i.playlist_id = p.id) FROM playlists p WHERE p.owner_id = ? AND p.description = 'From Plex'",
    )
    .bind(owner_id).fetch_one(&state.db).await.unwrap();
    assert_eq!(playlist, ("Road trip".into(), 1));

    // Again: nothing doubles. And newer state in Lithium stays.
    sqlx::query("UPDATE user_item_state SET position = 1200, last_played_at = '2026-06-01T00:00:00Z' WHERE user_id = ? AND item_id = ?")
        .bind(sam).bind(matrix).execute(&state.db).await.unwrap();
    sync().await;
    state.connections.wait_idle().await;
    let counts: (i64, i64) = sqlx::query_as("SELECT (SELECT count(*) FROM plays), (SELECT count(*) FROM playlists WHERE description = 'From Plex')")
        .fetch_one(&state.db).await.unwrap();
    assert_eq!(counts, (1, 1));
    assert_eq!(
        state_of(sam, matrix).await.1,
        1200.0,
        "Lithium's newer position stays"
    );

    // Override with Plex: Sam's newer position and Lithium rating give way to Plex's; the deleted
    // copy of "Road trip" comes back once; Lithium-made playlists and a person not linked stay.
    sqlx::query("INSERT INTO user_ratings (user_id, item_id, rating, rated_at) VALUES (?, ?, 4, '2026-06-01T00:00:00Z')")
        .bind(sam).bind(matrix).execute(&state.db).await.unwrap();
    let road_trip: i64 =
        sqlx::query_scalar("SELECT id FROM playlists WHERE description = 'From Plex'")
            .fetch_one(&state.db)
            .await
            .unwrap();
    call(
        &app,
        Method::DELETE,
        &format!("/api/v1/playlists/{road_trip}"),
        Some(&owner),
        None,
    )
    .await;
    let mine = json(
        call(
            &app,
            Method::POST,
            "/api/v1/playlists",
            Some(&owner),
            Some(json!({ "name": "Mine" })),
        )
        .await,
    )
    .await;
    assert!(mine["id"].is_i64(), "{mine}");
    let (kim, _) = common::create_user(&app, &owner, "kim", "user").await;
    sqlx::query("INSERT INTO user_item_state (user_id, item_id, watched, play_count, last_played_at) VALUES (?, ?, 1, 1, '2026-06-01T00:00:00Z')")
        .bind(kim).bind(matrix).execute(&state.db).await.unwrap();
    let override_path = format!("/api/v1/integrations/{id}/override");
    let plan = json(call(&app, Method::GET, &override_path, Some(&owner), None).await).await;
    let sam_plan = plan["people"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["user_id"] == sam)
        .unwrap()
        .clone();
    assert_eq!(
        sam_plan,
        json!({ "user_id": sam, "name": "sam", "states": 2, "plays": 0, "ratings": 1, "favorites": 0, "playlists": 0 }),
        "{plan}"
    );
    let status = call(
        &app,
        Method::POST,
        &override_path,
        Some(&owner),
        Some(json!({ "confirm": "owner" })),
    )
    .await
    .status();
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let name = created["name"].as_str().unwrap();
    let status = call(
        &app,
        Method::POST,
        &override_path,
        Some(&owner),
        Some(json!({ "confirm": name })),
    )
    .await
    .status();
    assert_eq!(status, StatusCode::ACCEPTED);
    state.connections.wait_idle().await;
    assert_eq!(state_of(sam, matrix).await.1, 600.0);
    let sam_rating: i64 = sqlx::query_scalar("SELECT count(*) FROM user_ratings WHERE user_id = ?")
        .bind(sam)
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(sam_rating, 0);
    assert_eq!(state_of(owner_id, matrix).await.2, 2);
    let counts: (i64, i64, i64) = sqlx::query_as("SELECT (SELECT count(*) FROM plays), (SELECT count(*) FROM playlists WHERE description = 'From Plex'), (SELECT count(*) FROM playlists WHERE name = 'Mine')")
        .fetch_one(&state.db).await.unwrap();
    assert_eq!(counts, (1, 1, 1));
    assert!(
        state_of(kim, matrix).await.0,
        "a person not linked keeps theirs"
    );
}

#[tokio::test]
async fn plex_copies_only_the_playlists_chosen() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let dir = tempfile::tempdir().unwrap();
    let library = common::create_library(&app, &owner, "movies", dir.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    sqlx::query(
        "INSERT INTO items (library_id, kind, title, sort_title, year, match_key, added_at, external_ids)
         VALUES (?, 'movie', 'The Matrix', 'the matrix', 1999, 'movie:the matrix', '2026-01-01T00:00:00Z', '{\"tmdb\":\"603\"}')",
    )
    .bind(library)
    .execute(&state.db)
    .await
    .unwrap();
    let url = plex().await;
    // As a sign-in makes it: no playlist chosen yet.
    let created = json(call(&app, Method::POST, "/api/v1/integrations", Some(&owner),
        Some(json!({ "kind": "plex", "url": url, "secret": "owner-token", "options": { "plex_tv": url, "playlist_keys": [] } }))).await).await;
    let id = created["id"].as_i64().unwrap();
    call(
        &app,
        Method::GET,
        &format!("/api/v1/integrations/{id}/people"),
        Some(&owner),
        None,
    )
    .await;
    let copies = || {
        let db = state.db.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "SELECT count(*) FROM playlists WHERE description = 'From Plex'",
            )
            .fetch_one(&db)
            .await
            .unwrap()
        }
    };
    let sync = || {
        let (app, owner, state) = (app.clone(), owner.clone(), state.clone());
        async move {
            call(
                &app,
                Method::POST,
                &format!("/api/v1/integrations/{id}/sync"),
                Some(&owner),
                None,
            )
            .await;
            state.connections.wait_idle().await;
        }
    };
    sync().await;
    assert_eq!(copies().await, 0);

    let choices = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/integrations/{id}/playlists"),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(
        choices,
        json!([{ "key": "p1", "title": "Road trip", "from": "Owner", "collection": false, "count": 2 }])
    );

    call(
        &app,
        Method::PATCH,
        &format!("/api/v1/integrations/{id}"),
        Some(&owner),
        Some(json!({ "options": { "plex_tv": url, "playlist_keys": ["p1"] } })),
    )
    .await;
    sync().await;
    assert_eq!(copies().await, 1);
}

/// A Plex server with one music library and a playlist, "Best of the best", that sends at most 100
/// entries a page (whatever is asked) with the list's total, as Plex may. The playlist can change
/// between syncs.
async fn plex_music(tracks: Vec<Value>, playlist: Arc<Mutex<Vec<Value>>>) -> String {
    use axum::extract::RawQuery;
    fn page(items: &[Value], query: Option<String>) -> axum::Json<Value> {
        let query = query.unwrap_or_default();
        let param = |name: &str| {
            query.split('&').find_map(|p| {
                p.strip_prefix(name)?
                    .strip_prefix('=')?
                    .parse::<usize>()
                    .ok()
            })
        };
        let start = param("X-Plex-Container-Start")
            .unwrap_or(0)
            .min(items.len());
        let size = param("X-Plex-Container-Size")
            .unwrap_or(usize::MAX)
            .min(100);
        let slice = &items[start..(start + size).min(items.len())];
        axum::Json(
            json!({ "MediaContainer": { "size": slice.len(), "totalSize": items.len(), "Metadata": slice } }),
        )
    }
    let count = playlist.lock().unwrap().len();
    let app = Router::new()
        .route("/api/v2/user", get(|| async { axum::Json(json!({ "uuid": "u-owner", "title": "Owner" })) }))
        .route("/library/sections", get(|| async {
            axum::Json(json!({ "MediaContainer": { "Directory": [{ "key": "3", "type": "artist", "title": "Music" }] } }))
        }))
        .route("/library/sections/3/all", get(move |RawQuery(q): RawQuery| async move { page(&tracks, q) }))
        .route("/library/sections/3/collections", get(|RawQuery(q): RawQuery| async move { page(&[], q) }))
        .route("/accounts", get(|| async { axum::Json(json!({ "MediaContainer": { "Account": [{ "id": 1, "name": "Owner" }] } })) }))
        .route("/status/sessions/history/all", get(|RawQuery(q): RawQuery| async move { page(&[], q) }))
        .route("/playlists", get(move |RawQuery(q): RawQuery| async move {
            page(&[json!({ "ratingKey": "p9", "title": "Best of the best", "leafCount": count })], q)
        }))
        .route("/playlists/p9/items", get(move |RawQuery(q): RawQuery| async move {
            let playlist = playlist.lock().unwrap().clone();
            page(&playlist, q)
        }));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(axum::serve(listener, app).into_future());
    url
}

#[tokio::test]
async fn plex_copies_every_track_of_a_long_playlist_and_counts_the_ones_lithium_lacks() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    // Lithium: Daft Punk's Discovery (One More Time with its MusicBrainz id), and 250 more tracks;
    // Digital Love's file is under another root than Plex's.
    let [omt, _, digital_love] = discovery(&state).await;
    let (library, album): (i64, i64) =
        sqlx::query_as("SELECT library_id, parent_id FROM items WHERE id = ?")
            .bind(omt)
            .fetch_one(&state.db)
            .await
            .unwrap();
    for n in 1..=250 {
        sqlx::query(
            "INSERT INTO items (library_id, parent_id, kind, title, sort_title, match_key, added_at)
             VALUES (?1, ?2, 'track', ?3, ?3, ?3, '2026-01-01T00:00:00Z')",
        )
        .bind(library)
        .bind(album)
        .bind(format!("Track {n}"))
        .execute(&state.db)
        .await
        .unwrap();
    }
    let folder: i64 = sqlx::query_scalar(
        "INSERT INTO library_folders (library_id, path) VALUES (?, '/Volumes/Music') RETURNING id",
    )
    .bind(library)
    .fetch_one(&state.db)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO media_files (item_id, library_id, folder_id, path, size, modified_at, added_at)
         VALUES (?, ?, ?, '/Volumes/Music/Daft Punk/Discovery/03 Digital Love.flac', 1, 0, '2026-01-01T00:00:00Z')",
    )
    .bind(digital_love)
    .bind(library)
    .bind(folder)
    .execute(&state.db)
    .await
    .unwrap();

    // Plex: the 250 by name, One More Time by its id under another title, Digital Love only by its
    // file (Plex's agent renamed its artist and album), and a track Lithium hasn't.
    let mut tracks: Vec<Value> = (1..=250)
        .map(|n| json!({ "ratingKey": format!("t{n}"), "title": format!("Track {n}"), "parentTitle": "Discovery", "grandparentTitle": "Daft Punk" }))
        .collect();
    tracks.push(json!({ "ratingKey": "omt", "title": "One More Time (Radio Edit)", "parentTitle": "Singles", "grandparentTitle": "Daft Punk", "Guid": [{ "id": "mbid://mb-omt" }] }));
    tracks.push(json!({ "ratingKey": "dl", "title": "Digital Love", "parentTitle": "Discovery (2001)", "grandparentTitle": "Daft Punk & Friends",
        "Media": [{ "Part": [{ "file": "/data/media/Discovery/03 Digital Love.flac" }] }] }));
    tracks.push(json!({ "ratingKey": "x", "title": "Not Here", "parentTitle": "Elsewhere", "grandparentTitle": "Nobody" }));
    // The playlist: every track, and Track 1 twice.
    let mut playlist: Vec<Value> = tracks
        .iter()
        .map(|t| json!({ "ratingKey": t["ratingKey"] }))
        .collect();
    playlist.push(json!({ "ratingKey": "t1" }));
    let playlist = Arc::new(Mutex::new(playlist));
    let url = plex_music(tracks, playlist.clone()).await;

    let created = json(call(&app, Method::POST, "/api/v1/integrations", Some(&owner),
        Some(json!({ "kind": "plex", "url": url, "secret": "owner-token", "options": { "plex_tv": url } }))).await).await;
    let id = created["id"].as_i64().unwrap();
    let path = format!("/api/v1/integrations/{id}/sync");
    for run in 0..2 {
        call(&app, Method::POST, &path, Some(&owner), None).await;
        state.connections.wait_idle().await;
        let cards = json(
            call(
                &app,
                Method::GET,
                "/api/v1/integrations",
                Some(&owner),
                None,
            )
            .await,
        )
        .await;
        assert!(cards[0]["last_error"].is_null(), "{cards}");
        let counts = &cards[0]["last_result"]["counts"];
        assert_eq!(counts["playlist items missing"], 1, "{cards}");
        assert_eq!(counts["playlist repeats"], 1, "{cards}");
        assert_eq!(
            counts["playlist items"],
            if run == 0 { json!(252) } else { Value::Null },
            "the second run adds nothing: {cards}"
        );
        assert_eq!(
            cards[0]["last_result"]["unmatched"],
            json!(["Nobody · Not Here"])
        );
    }
    let items: Vec<String> = sqlx::query_scalar(
        "SELECT t.title FROM playlist_items i JOIN playlists p ON p.id = i.playlist_id JOIN items t ON t.id = i.item_id
         WHERE p.name = 'Best of the best' ORDER BY i.position",
    )
    .fetch_all(&state.db)
    .await
    .unwrap();
    assert_eq!(items.len(), 252);
    assert_eq!(items[0], "Track 1");
    assert_eq!(items[249], "Track 250");
    assert_eq!(&items[250..], ["One More Time", "Digital Love"]);

    // Reordered in Plex (Digital Love first, Track 1 last), with a song added in Lithium: the next
    // sync follows Plex's order and keeps the Lithium one after Plex's.
    let mine: i64 = sqlx::query_scalar("SELECT id FROM items WHERE title = 'Aerodynamic'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let road: i64 = sqlx::query_scalar("SELECT id FROM playlists WHERE name = 'Best of the best'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    sqlx::query("INSERT INTO playlist_items (playlist_id, item_id, position, added_by, added_at) VALUES (?, ?, 0, 1, 0)")
        .bind(road)
        .bind(mine)
        .execute(&state.db)
        .await
        .unwrap();
    {
        let mut playlist = playlist.lock().unwrap();
        let first = playlist.remove(0);
        playlist.push(first);
        let dl = playlist
            .iter()
            .position(|e| e["ratingKey"] == "dl")
            .unwrap();
        let dl = playlist.remove(dl);
        playlist.insert(0, dl);
    }
    call(&app, Method::POST, &path, Some(&owner), None).await;
    state.connections.wait_idle().await;
    let items: Vec<String> = sqlx::query_scalar(
        "SELECT t.title FROM playlist_items i JOIN playlists p ON p.id = i.playlist_id JOIN items t ON t.id = i.item_id
         WHERE p.name = 'Best of the best' ORDER BY i.position",
    )
    .fetch_all(&state.db)
    .await
    .unwrap();
    assert_eq!(items.len(), 253);
    assert_eq!(&items[..2], ["Digital Love", "Track 2"]);
    assert_eq!(&items[250..], ["One More Time", "Track 1", "Aerodynamic"]);
}

/// Signing in keeps the first of Plex's addresses that answers (a home one can be out of reach, behind
/// a VPN), the home one when none does.
#[tokio::test]
async fn plex_sign_in_keeps_an_address_that_answers() {
    use lithium_server::connections::plex::servers;
    let listen = || async { tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap() };
    let address = |l: &tokio::net::TcpListener| format!("http://{}", l.local_addr().unwrap());
    let (alive, dead) = (listen().await, listen().await);
    let (url, closed) = (address(&alive), address(&dead));
    drop(dead);
    let resources = {
        let (url, closed) = (url.clone(), closed.clone());
        move || {
            let server = |id: &str, connections: Value| json!({ "provides": "server", "owned": true, "clientIdentifier": id, "name": id, "connections": connections });
            let answer = json!([
                server("away", json!([
                    { "uri": format!("{url}/relay"), "local": false, "relay": true },
                    { "uri": url, "local": false, "relay": false },
                    { "uri": closed, "local": true, "relay": false },
                ])),
                server("off", json!([{ "uri": format!("{closed}/public"), "local": false }, { "uri": closed, "local": true }])),
                { "provides": "player", "owned": true, "clientIdentifier": "tv" },
            ]);
            async move { axum::Json(answer) }
        }
    };
    let app = Router::new()
        .route("/api/v2/resources", get(resources))
        .route("/identity", get(|| async { "" }))
        .route("/relay/identity", get(|| async { "" }));
    tokio::spawn(axum::serve(alive, app).into_future());
    let found = servers(&url, "token", "client").await.unwrap();
    assert_eq!(
        found,
        [
            ("away".to_owned(), "away".to_owned(), url),
            ("off".to_owned(), "off".to_owned(), closed)
        ]
    );
}

/// A music library made directly (no scan removes its items): Daft Punk's Discovery with One More
/// Time (MusicBrainz id `mb-omt`), Aerodynamic and Digital Love. Returns the three tracks.
async fn discovery(state: &AppState) -> [i64; 3] {
    let library: i64 = sqlx::query_scalar(
        "INSERT INTO libraries (name, kind, created_at, last_scan_at)
         VALUES ('Music', 'music', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z') RETURNING id",
    )
    .fetch_one(&state.db)
    .await
    .unwrap();
    let insert = async |parent: Option<i64>, kind: &str, title: &str, ids: &str| -> i64 {
        sqlx::query_scalar(
            "INSERT INTO items (library_id, parent_id, kind, title, sort_title, match_key, metadata_status, added_at, external_ids)
             VALUES (?, ?, ?, ?, ?, ?, 'matched', '2026-01-01T00:00:00Z', ?) RETURNING id",
        )
        .bind(library)
        .bind(parent)
        .bind(kind)
        .bind(title)
        .bind(title)
        .bind(format!("{kind}:{title}"))
        .bind(ids)
        .fetch_one(&state.db)
        .await
        .unwrap()
    };
    let artist = insert(None, "artist", "Daft Punk", "{}").await;
    let album = insert(Some(artist), "album", "Discovery", "{}").await;
    [
        insert(
            Some(album),
            "track",
            "One More Time",
            r#"{"musicbrainz":"mb-omt"}"#,
        )
        .await,
        insert(Some(album), "track", "Aerodynamic", "{}").await,
        insert(Some(album), "track", "Digital Love", "{}").await,
    ]
}

/// Runs a connection's import and returns its card once done.
async fn import(app: &Router, state: &AppState, owner: &str, id: i64) -> Value {
    let (status, _) = post(
        app,
        owner,
        &format!("/api/v1/integrations/{id}/sync"),
        json!({}),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    state.connections.wait_idle().await;
    let cards = json(call(app, Method::GET, "/api/v1/integrations", Some(owner), None).await).await;
    cards
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["id"] == id)
        .cloned()
        .unwrap()
}

async fn favorites(state: &AppState, user: i64) -> Vec<i64> {
    sqlx::query_scalar(
        "SELECT i.item_id FROM playlist_items i JOIN playlists p ON p.id = i.playlist_id
         WHERE p.owner_id = ? AND p.kind = 'favorites' ORDER BY i.item_id",
    )
    .bind(user)
    .fetch_all(&state.db)
    .await
    .unwrap()
}

async fn copied(state: &AppState, from: &str) -> Vec<(String, i64)> {
    sqlx::query_as(
        "SELECT p.name, (SELECT count(*) FROM playlist_items i WHERE i.playlist_id = p.id) FROM playlists p
         WHERE p.description = ? ORDER BY p.name",
    )
    .bind(from)
    .fetch_all(&state.db)
    .await
    .unwrap()
}

async fn plays_of(state: &AppState, user: i64, item: i64) -> (i64, String) {
    sqlx::query_as(
        "SELECT play_count, last_played_at FROM user_item_state WHERE user_id = ? AND item_id = ?",
    )
    .bind(user)
    .bind(item)
    .fetch_one(&state.db)
    .await
    .unwrap()
}

/// Jellyfin as the import reads it, with API key "jf-key": users Owner and Sam; Owner's songs
/// (one renamed but with its MusicBrainz id, one by name, one Lithium lacks, one untouched) and
/// playlists (music and video).
async fn jellyfin() -> String {
    use axum::extract::{Path, RawQuery};
    fn allowed(headers: &HeaderMap) -> bool {
        headers
            .get("authorization")
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.contains("Token=\"jf-key\""))
    }
    let song = |name: &str, artist: &str, ids: Value, data: Value| json!({ "Id": format!("j-{name}"), "Name": name, "Album": "Discovery", "AlbumArtist": artist, "Artists": [artist], "ProviderIds": ids, "UserData": data });
    let songs = json!([
        song(
            "One More Time (Radio Edit)",
            "Daft Punk",
            json!({ "MusicBrainzTrack": "mb-omt" }),
            json!({ "IsFavorite": true, "PlayCount": 3, "Played": true, "LastPlayedDate": "2026-01-02T10:00:00.0000000Z", "Rating": 8.0 })
        ),
        song(
            "Aerodynamic",
            "Daft Punk",
            json!({}),
            json!({ "IsFavorite": false, "PlayCount": 1, "Played": true, "LastPlayedDate": "2026-01-03T10:00:00Z" })
        ),
        song(
            "Nowhere Song",
            "Nobody",
            json!({}),
            json!({ "IsFavorite": true, "PlayCount": 0 })
        ),
        song(
            "Digital Love",
            "Daft Punk",
            json!({}),
            json!({ "IsFavorite": false, "PlayCount": 0 })
        ),
    ]);
    let entries = json!([songs[1], songs[3], songs[2]]);
    let app = Router::new()
        .route("/System/Info", get(|headers: HeaderMap| async move {
            if !allowed(&headers) { return StatusCode::UNAUTHORIZED.into_response(); }
            axum::Json(json!({ "ServerName": "Den", "Version": "10.10.3" })).into_response()
        }))
        .route("/Users", get(|headers: HeaderMap| async move {
            if !allowed(&headers) { return StatusCode::UNAUTHORIZED.into_response(); }
            axum::Json(json!([{ "Id": "u-owner", "Name": "Owner" }, { "Id": "u-sam", "Name": "Sam" }])).into_response()
        }))
        .route("/Users/{id}/Items", get(move |Path(id): Path<String>, RawQuery(q): RawQuery, headers: HeaderMap| {
            let songs = songs.clone();
            async move {
                if !allowed(&headers) { return StatusCode::UNAUTHORIZED.into_response(); }
                let q = q.unwrap_or_default();
                let items = match (id.as_str(), q.contains("IncludeItemTypes=Audio")) {
                    ("u-owner", true) => songs,
                    ("u-owner", false) => json!([{ "Id": "pl1", "Name": "Mix", "MediaType": "Audio" }, { "Id": "pl2", "Name": "Films", "MediaType": "Video" }]),
                    _ => json!([]),
                };
                axum::Json(json!({ "Items": items, "TotalRecordCount": items.as_array().unwrap().len() })).into_response()
            }
        }))
        .route("/Playlists/{id}/Items", get(move |Path(id): Path<String>| {
            let entries = entries.clone();
            async move { axum::Json(json!({ "Items": if id == "pl1" { entries } else { json!([{ "Id": "x" }]) } })) }
        }));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(axum::serve(listener, app).into_future());
    url
}

#[tokio::test]
async fn jellyfin_brings_each_persons_favorites_ratings_plays_and_playlists_once() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (sam, sam_token) = common::create_user(&app, &owner, "sam", "user").await;
    let owner_id: i64 = sqlx::query_scalar("SELECT id FROM users WHERE username = 'owner'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let [one_more_time, aerodynamic, digital_love] = discovery(&state).await;
    let url = jellyfin().await;

    // A key is needed; then it's never sent back.
    let (status, _) = post(
        &app,
        &owner,
        "/api/v1/integrations",
        json!({ "kind": "jellyfin", "url": url }),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, created) = post(
        &app,
        &owner,
        "/api/v1/integrations",
        json!({ "kind": "jellyfin", "url": url, "secret": "jf-key" }),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(created["name"], "Jellyfin");
    assert!(!created.to_string().contains("jf-key"), "{created}");
    let id = created["id"].as_i64().unwrap();
    let (_, test) = post(
        &app,
        &owner,
        &format!("/api/v1/integrations/{id}/test"),
        json!({}),
    )
    .await;
    assert_eq!(test["app"], "Jellyfin 10.10.3 · Den", "{test}");

    // Not for people who aren't admins.
    let (status, _) = post(
        &app,
        &sam_token,
        &format!("/api/v1/integrations/{id}/sync"),
        json!({}),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let status = call(
        &app,
        Method::GET,
        "/api/v1/integrations",
        Some(&sam_token),
        None,
    )
    .await
    .status();
    assert_eq!(status, StatusCode::FORBIDDEN);

    // Jellyfin's users, mapped by name.
    let people = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/integrations/{id}/people"),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(
        people,
        json!([
            { "external_id": "u-owner", "external_name": "Owner", "user_id": owner_id, "secret_set": false },
            { "external_id": "u-sam", "external_name": "Sam", "user_id": sam, "secret_set": false },
        ])
    );

    let card = import(&app, &state, &owner, id).await;
    assert!(card["last_error"].is_null(), "{card}");
    assert_eq!(
        card["last_result"]["unmatched"],
        json!(["Nobody · Nowhere Song"]),
        "{card}"
    );
    assert_eq!(
        card["last_result"]["counts"],
        json!({ "favorites": 1, "played": 2, "playlists": 1, "playlist items": 2, "ratings": 1, "unmatched": 1 }),
        "{card}"
    );
    // By MusicBrainz id though renamed; by artist, album and title.
    assert_eq!(favorites(&state, owner_id).await, vec![one_more_time]);
    assert_eq!(
        plays_of(&state, owner_id, one_more_time).await,
        (3, "2026-01-02T10:00:00Z".into())
    );
    assert_eq!(
        plays_of(&state, owner_id, aerodynamic).await,
        (1, "2026-01-03T10:00:00Z".into())
    );
    let rating: f64 =
        sqlx::query_scalar("SELECT rating FROM user_ratings WHERE user_id = ? AND item_id = ?")
            .bind(owner_id)
            .bind(one_more_time)
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert_eq!(rating, 8.0);
    // The music playlist only, with what Lithium has, in Jellyfin's order.
    assert_eq!(
        copied(&state, "From Jellyfin").await,
        vec![("Mix".to_owned(), 2)]
    );
    let order: Vec<i64> = sqlx::query_scalar(
        "SELECT i.item_id FROM playlist_items i JOIN playlists p ON p.id = i.playlist_id WHERE p.name = 'Mix' ORDER BY i.position",
    )
    .fetch_all(&state.db)
    .await
    .unwrap();
    assert_eq!(order, vec![aerodynamic, digital_love]);
    // Nothing imported is sent on to a listening service.
    let queued: i64 = sqlx::query_scalar("SELECT count(*) FROM scrobble_queue")
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(queued, 0);

    // Again: nothing twice; a favorite removed in Lithium stays removed; Lithium's newer play stays.
    sqlx::query("DELETE FROM playlist_items WHERE item_id = ? AND playlist_id IN (SELECT id FROM playlists WHERE kind = 'favorites')")
        .bind(one_more_time)
        .execute(&state.db)
        .await
        .unwrap();
    sqlx::query(
        "UPDATE user_item_state SET last_played_at = '2026-06-01T00:00:00Z' WHERE item_id = ?",
    )
    .bind(aerodynamic)
    .execute(&state.db)
    .await
    .unwrap();
    let card = import(&app, &state, &owner, id).await;
    assert_eq!(
        card["last_result"]["counts"],
        json!({ "unmatched": 1 }),
        "{card}"
    );
    assert!(favorites(&state, owner_id).await.is_empty());
    assert_eq!(copied(&state, "From Jellyfin").await.len(), 1);
    assert_eq!(
        plays_of(&state, owner_id, aerodynamic).await,
        (1, "2026-06-01T00:00:00Z".into())
    );

    // Override: Lithium's music state goes, Jellyfin's comes back as it is. Digital Love (a ref
    // other servers know) was played in Lithium only; Aerodynamic has a Lithium play in history.
    sqlx::query(
        "UPDATE items SET external_ids = '{\"musicbrainz\":\"discovery\"}' WHERE kind = 'album'",
    )
    .execute(&state.db)
    .await
    .unwrap();
    sqlx::query("UPDATE items SET index_number = 3 WHERE id = ?")
        .bind(digital_love)
        .execute(&state.db)
        .await
        .unwrap();
    sqlx::query("INSERT INTO user_item_state (user_id, item_id, watched, play_count, last_played_at) VALUES (?, ?, 1, 7, '2026-07-01T00:00:00Z')")
        .bind(owner_id)
        .bind(digital_love)
        .execute(&state.db)
        .await
        .unwrap();
    sqlx::query("INSERT INTO plays (user_id, item_id, started_at, updated_at, last_position, duration, seconds) VALUES (?, ?, '2026-07-01T00:00:00Z', '2026-07-01T00:04:00Z', 240, 240, 240)")
        .bind(owner_id)
        .bind(aerodynamic)
        .execute(&state.db)
        .await
        .unwrap();
    let override_path = format!("/api/v1/integrations/{id}/override");
    let plan = json(call(&app, Method::GET, &override_path, Some(&owner), None).await).await;
    assert_eq!(
        plan["people"][0],
        json!({ "user_id": owner_id, "name": "Owner", "states": 3, "plays": 0, "ratings": 1, "favorites": 0, "playlists": 1 }),
        "{plan}"
    );
    assert!(
        plan["copy_folder"]
            .as_str()
            .unwrap()
            .ends_with("before-override")
    );

    // Refused: not an admin, a name that differs, while it imports.
    let (status, _) = post(
        &app,
        &sam_token,
        &override_path,
        json!({ "confirm": "Jellyfin" }),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _) = post(&app, &owner, &override_path, json!({ "confirm": "jelly" })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let slot = state.connections.claim(id, false).unwrap();
    let (status, _) = post(
        &app,
        &owner,
        &override_path,
        json!({ "confirm": "Jellyfin" }),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    drop(slot);

    let (status, card) = post(
        &app,
        &owner,
        &override_path,
        json!({ "confirm": " Jellyfin " }),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED, "{card}");
    state.connections.wait_idle().await;
    let cards = json(
        call(
            &app,
            Method::GET,
            "/api/v1/integrations",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert!(cards[0]["last_error"].is_null(), "{cards}");
    assert_eq!(cards[0]["last_result"]["counts"]["favorites"], 1, "{cards}");
    assert_eq!(cards[0]["overriding"], false);
    // The favorite removed in Lithium is back; Jellyfin's plays as they are; Lithium-only state gone.
    assert_eq!(favorites(&state, owner_id).await, vec![one_more_time]);
    assert_eq!(
        plays_of(&state, owner_id, aerodynamic).await,
        (1, "2026-01-03T10:00:00Z".into())
    );
    let digital: i64 = sqlx::query_scalar("SELECT count(*) FROM user_item_state WHERE item_id = ?")
        .bind(digital_love)
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(digital, 0);
    // Stamped as removed, so the person's other servers forget it too.
    let stamp: bool = sqlx::query_scalar(
        "SELECT deleted FROM user_sync WHERE user_id = ? AND key = 'state:mb-discovery~t3'",
    )
    .bind(owner_id)
    .fetch_one(&state.db)
    .await
    .unwrap();
    assert!(stamp);
    // The Jellyfin playlist is copied again, once; history and listening services untouched.
    assert_eq!(
        copied(&state, "From Jellyfin").await,
        vec![("Mix".to_owned(), 2)]
    );
    let history: i64 = sqlx::query_scalar("SELECT count(*) FROM plays WHERE user_id = ?")
        .bind(owner_id)
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(history, 1);
    let queued: i64 = sqlx::query_scalar("SELECT count(*) FROM scrobble_queue")
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(queued, 0);

    // A copy of the database before each override; the 3 newest are kept.
    for _ in 0..3 {
        post(
            &app,
            &owner,
            &override_path,
            json!({ "confirm": "Jellyfin" }),
        )
        .await;
        state.connections.wait_idle().await;
    }
    let copies = std::fs::read_dir(state.data_dir.join("before-override"))
        .unwrap()
        .count();
    assert_eq!(copies, 3);
}

/// Navidrome over Subsonic, for "owner" with password "nd-pass": songs played and rated, starred
/// songs, and playlists (their own and someone else's).
async fn navidrome() -> String {
    use axum::extract::{Path, Query};
    use std::collections::HashMap;
    fn md5_hex(text: &str) -> String {
        use md5::{Digest, Md5};
        Md5::digest(text.as_bytes())
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect()
    }
    let song = |title: &str, extra: Value| {
        let mut song = json!({ "id": format!("n-{title}"), "title": title, "album": "Discovery", "artist": "Daft Punk", "displayAlbumArtist": "Daft Punk" });
        song.as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        song
    };
    let app = Router::new().route(
        "/rest/{method}",
        get(move |Path(method): Path<String>, Query(q): Query<HashMap<String, String>>| async move {
            let answer = |body: Value| {
                let mut response = json!({ "status": "ok", "version": "1.16.1", "type": "navidrome", "serverVersion": "0.53.3" });
                response.as_object_mut().unwrap().extend(body.as_object().unwrap().clone());
                axum::Json(json!({ "subsonic-response": response }))
            };
            let failed = |code: i64| answer(json!({ "status": "failed", "error": { "code": code, "message": "no" } }));
            let Some(user) = q.get("u") else { return failed(10) };
            let signed = q.get("t").zip(q.get("s")).is_some_and(|(t, s)| *t == md5_hex(&format!("nd-pass{s}")));
            if user != "owner" || !signed {
                return failed(40);
            }
            match method.as_str() {
                "ping" => answer(json!({})),
                "search3" if q.get("songOffset").map(String::as_str) == Some("0") => answer(json!({ "searchResult3": { "song": [
                    song("One More Time", json!({ "playCount": 2, "played": "2026-01-05T10:00:00Z", "userRating": 4 })),
                    song("Digital Love", json!({ "playCount": 0 })),
                    song("Elsewhere", json!({ "playCount": 5, "played": "2026-01-05T10:00:00Z", "artist": "Nobody", "displayAlbumArtist": "Nobody" })),
                ] } })),
                "search3" => answer(json!({ "searchResult3": {} })),
                "getStarred2" => answer(json!({ "starred2": { "song": [song("Digital Love", json!({}))] } })),
                "getPlaylists" => answer(json!({ "playlists": { "playlist": [
                    { "id": "n1", "name": "Night", "owner": "owner" },
                    { "id": "n2", "name": "Theirs", "owner": "bob" },
                ] } })),
                "getPlaylist" => answer(json!({ "playlist": { "entry": [song("One More Time", json!({})), song("Aerodynamic", json!({}))] } })),
                _ => failed(0),
            }
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(axum::serve(listener, app).into_future());
    url
}

#[tokio::test]
async fn navidrome_imports_each_person_with_their_own_password() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (_, sam_token) = common::create_user(&app, &owner, "sam", "user").await;
    let owner_id: i64 = sqlx::query_scalar("SELECT id FROM users WHERE username = 'owner'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let [one_more_time, _, digital_love] = discovery(&state).await;
    let url = navidrome().await;

    let (status, _) = post(
        &app,
        &owner,
        "/api/v1/integrations",
        json!({ "kind": "navidrome", "url": "ftp://music" }),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, created) = post(
        &app,
        &owner,
        "/api/v1/integrations",
        json!({ "kind": "navidrome", "url": url }),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let id = created["id"].as_i64().unwrap();
    // Who answers, without signing in.
    let (_, test) = post(
        &app,
        &owner,
        &format!("/api/v1/integrations/{id}/test"),
        json!({}),
    )
    .await;
    assert_eq!(test["app"], "Navidrome 0.53.3", "{test}");

    let people = format!("/api/v1/integrations/{id}/people");
    let put = |token: &str, body: Value| {
        let (app, people, token) = (app.clone(), people.clone(), token.to_owned());
        async move {
            call(&app, Method::PUT, &people, Some(&token), Some(body))
                .await
                .status()
        }
    };
    // Only admins; a wrong password or none isn't saved.
    assert_eq!(
        put(
            &sam_token,
            json!({ "external_id": "owner", "user_id": owner_id, "password": "nd-pass" })
        )
        .await,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        put(
            &owner,
            json!({ "external_id": "owner", "user_id": owner_id, "password": "wrong" })
        )
        .await,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        put(
            &owner,
            json!({ "external_id": "owner", "user_id": owner_id })
        )
        .await,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        put(
            &owner,
            json!({ "external_id": "owner", "user_id": owner_id, "password": "nd-pass" })
        )
        .await,
        StatusCode::NO_CONTENT
    );
    // Saved, never sent back; kept when changed without a new one.
    assert_eq!(
        put(
            &owner,
            json!({ "external_id": "owner", "user_id": owner_id })
        )
        .await,
        StatusCode::NO_CONTENT
    );
    let listed = json(call(&app, Method::GET, &people, Some(&owner), None).await).await;
    assert_eq!(
        listed,
        json!([{ "external_id": "owner", "external_name": "owner", "user_id": owner_id, "secret_set": true }])
    );
    let stored: String = sqlx::query_scalar("SELECT secret FROM app_connection_users")
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert!(!stored.contains("nd-pass"), "sealed");

    let card = import(&app, &state, &owner, id).await;
    assert!(card["last_error"].is_null(), "{card}");
    assert_eq!(
        card["last_result"]["unmatched"],
        json!(["Nobody · Elsewhere"]),
        "{card}"
    );
    assert_eq!(favorites(&state, owner_id).await, vec![digital_love]);
    assert_eq!(
        plays_of(&state, owner_id, one_more_time).await,
        (2, "2026-01-05T10:00:00Z".into())
    );
    let rating: f64 = sqlx::query_scalar("SELECT rating FROM user_ratings WHERE item_id = ?")
        .bind(one_more_time)
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(rating, 8.0, "4 stars of 5");
    // Their own playlist only.
    assert_eq!(
        copied(&state, "From Navidrome").await,
        vec![("Night".to_owned(), 2)]
    );

    let card = import(&app, &state, &owner, id).await;
    assert_eq!(
        card["last_result"]["counts"],
        json!({ "unmatched": 1 }),
        "{card}"
    );
    assert_eq!(copied(&state, "From Navidrome").await.len(), 1);
    assert_eq!(favorites(&state, owner_id).await, vec![digital_love]);

    // Removing the account.
    assert_eq!(
        put(&owner, json!({ "external_id": "owner", "user_id": null })).await,
        StatusCode::NO_CONTENT
    );
    let listed = json(call(&app, Method::GET, &people, Some(&owner), None).await).await;
    assert_eq!(listed, json!([]));
}

/// A person connects their own Plex from Watch history: a server shared with them, the playlist they
/// chose, to their account only; admins don't see it; disconnecting removes it.
#[tokio::test]
async fn a_person_imports_their_own_plex_to_their_account_only() {
    let url = plex().await;
    // SAFETY: nextest runs each test in its own process.
    unsafe { std::env::set_var("LITHIUM_PLEX_TV", &url) };
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (sam, sam_token) = common::create_user(&app, &owner, "sam", "user").await;
    let (_, kim_token) = common::create_user(&app, &owner, "kim", "user").await;
    let owner_id: i64 = sqlx::query_scalar("SELECT id FROM users WHERE username = 'owner'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let dir = tempfile::tempdir().unwrap();
    let library = common::create_library(&app, &owner, "movies", dir.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let matrix: i64 = sqlx::query_scalar(
        "INSERT INTO items (library_id, kind, title, sort_title, year, match_key, added_at, external_ids)
         VALUES (?, 'movie', 'The Matrix', 'the matrix', 1999, 'movie:matrix', '2026-01-01T00:00:00Z', '{\"tmdb\":\"603\"}') RETURNING id",
    )
    .bind(library)
    .fetch_one(&state.db)
    .await
    .unwrap();
    let me = |path: &str| format!("/api/v1/me/plex{path}");

    // Signing in with Plex: a code, then the account once approved.
    let sign_in = json(call(&app, Method::POST, &me("/pin"), Some(&sam_token), None).await).await;
    assert_eq!(sign_in["code"], "ABCD");
    let client = sign_in["client_id"].as_str().unwrap().to_owned();
    let mine = json(
        call(
            &app,
            Method::GET,
            &me(&format!("/pin/7?client_id={client}")),
            Some(&sam_token),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(mine["account"], "owner", "{mine}");
    assert!(mine["server_id"].is_null());
    let servers =
        json(call(&app, Method::GET, &me("/servers"), Some(&sam_token), None).await).await;
    assert_eq!(
        servers,
        json!([{ "id": "srv-den", "name": "Den", "owned": false }])
    );
    let refused = call(&app, Method::POST, &me("/sync"), Some(&sam_token), None).await;
    assert_eq!(
        refused.status(),
        StatusCode::BAD_REQUEST,
        "no server chosen yet"
    );
    let refused = call(
        &app,
        Method::PATCH,
        &me(""),
        Some(&sam_token),
        Some(json!({ "server_id": "srv-elsewhere" })),
    )
    .await;
    assert_eq!(refused.status(), StatusCode::BAD_REQUEST);

    // The shared server, and its playlist "Road trip".
    let chosen = json(
        call(
            &app,
            Method::PATCH,
            &me(""),
            Some(&sam_token),
            Some(json!({ "server_id": "srv-den" })),
        )
        .await,
    )
    .await;
    assert_eq!(chosen["server_name"], "Den");
    let playlists =
        json(call(&app, Method::GET, &me("/playlists"), Some(&sam_token), None).await).await;
    assert_eq!(playlists[0]["key"], "p1", "{playlists}");
    assert_eq!(
        playlists.as_array().unwrap().len(),
        1,
        "no library collections: {playlists}"
    );
    call(
        &app,
        Method::PATCH,
        &me(""),
        Some(&sam_token),
        Some(json!({ "playlist_keys": ["p1"] })),
    )
    .await;
    // Sam can't see the films yet: nothing comes to his account, and the result says why.
    let started = call(&app, Method::POST, &me("/sync"), Some(&sam_token), None).await;
    assert_eq!(started.status(), StatusCode::ACCEPTED);
    state.connections.wait_idle().await;
    let done = json(call(&app, Method::GET, &me(""), Some(&sam_token), None).await).await;
    assert_eq!(done["last_result"]["counts"]["hidden"], 2, "{done}");
    let written: i64 = sqlx::query_scalar(
        "SELECT (SELECT count(*) FROM user_item_state) + (SELECT count(*) FROM user_ratings) + (SELECT count(*) FROM playlists WHERE description = 'From Plex')",
    )
    .fetch_one(&state.db)
    .await
    .unwrap();
    assert_eq!(written, 0, "nothing of a library Sam can't see");

    // Given the library, the next import brings it.
    let given = call(
        &app,
        Method::PUT,
        &format!("/api/v1/users/{sam}/libraries"),
        Some(&owner),
        Some(json!({ "library_ids": [library] })),
    )
    .await;
    assert_eq!(given.status(), StatusCode::OK);
    let started = call(&app, Method::POST, &me("/sync"), Some(&sam_token), None).await;
    assert_eq!(started.status(), StatusCode::ACCEPTED);
    state.connections.wait_idle().await;
    let done = json(call(&app, Method::GET, &me(""), Some(&sam_token), None).await).await;
    assert!(done["last_error"].is_null(), "{done}");
    assert_eq!(
        done["last_result"]["notes"].as_array().map(Vec::len),
        Some(1),
        "a shared server keeps its history: {done}"
    );

    // Sam's: watched twice, rated, the playlist; nobody else's.
    let watched: (bool, i64) = sqlx::query_as(
        "SELECT watched, play_count FROM user_item_state WHERE user_id = ? AND item_id = ?",
    )
    .bind(sam)
    .bind(matrix)
    .fetch_one(&state.db)
    .await
    .unwrap();
    assert_eq!(watched, (true, 2));
    let rating: f64 =
        sqlx::query_scalar("SELECT rating FROM user_ratings WHERE user_id = ? AND item_id = ?")
            .bind(sam)
            .bind(matrix)
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert_eq!(rating, 9.0);
    let owners: Vec<i64> =
        sqlx::query_scalar("SELECT owner_id FROM playlists WHERE description = 'From Plex'")
            .fetch_all(&state.db)
            .await
            .unwrap();
    assert_eq!(owners, vec![sam]);
    let others: i64 = sqlx::query_scalar("SELECT count(*) FROM user_item_state WHERE user_id != ?")
        .bind(sam)
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(others, 0, "nobody else's state changed");
    let plays: i64 = sqlx::query_scalar("SELECT count(*) FROM plays")
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(plays, 0, "no dated history from a shared server");

    // Admins don't see it, and can't open it; Kim has none.
    let id: i64 = sqlx::query_scalar("SELECT id FROM app_connections WHERE owner_user_id = ?")
        .bind(sam)
        .fetch_one(&state.db)
        .await
        .unwrap();
    let listed = json(
        call(
            &app,
            Method::GET,
            "/api/v1/integrations",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(listed, json!([]));
    for path in [
        format!("/api/v1/integrations/{id}/people"),
        format!("/api/v1/integrations/{id}/playlists"),
    ] {
        let refused = call(&app, Method::GET, &path, Some(&owner), None).await;
        assert_eq!(refused.status(), StatusCode::NOT_FOUND, "{path}");
    }
    let refused = call(
        &app,
        Method::DELETE,
        &format!("/api/v1/integrations/{id}"),
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(refused.status(), StatusCode::NOT_FOUND);
    let none = json(call(&app, Method::GET, &me(""), Some(&kim_token), None).await).await;
    assert!(none.is_null());
    assert_eq!(
        call(&app, Method::DELETE, &me(""), Some(&kim_token), None)
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
    let _ = owner_id;

    // Disconnected: gone, what came stays.
    assert_eq!(
        call(&app, Method::DELETE, &me(""), Some(&sam_token), None)
            .await
            .status(),
        StatusCode::NO_CONTENT
    );
    assert!(
        json(call(&app, Method::GET, &me(""), Some(&sam_token), None).await)
            .await
            .is_null()
    );
    let kept: i64 = sqlx::query_scalar("SELECT count(*) FROM user_ratings WHERE user_id = ?")
        .bind(sam)
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(kept, 1);
}
