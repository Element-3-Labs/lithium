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

    // A person who isn't an admin sees nothing of it.
    let (_, sam) = common::create_user(&app, &owner, "sam", "user").await;
    let refused = call(&app, Method::GET, "/api/v1/integrations", Some(&sam), None).await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);
    let refused = call(&app, Method::GET, &list_path, Some(&sam), None).await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);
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
    let app = Router::new()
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
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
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
            { "external_id": "u-owner", "external_name": "Owner", "user_id": owner_id },
            { "external_id": "u-sam", "external_name": "Sam", "user_id": sam },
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
