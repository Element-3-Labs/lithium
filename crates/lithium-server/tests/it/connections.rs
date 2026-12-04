//! Connections to other media apps: keys kept secret, tests, and syncing the *arr apps'
//! monitored titles into the wanted list (stub Radarr and Sonarr servers).

use crate::common;

use axum::Router;
use axum::http::{HeaderMap, Method, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use common::{call, json, setup_owner};
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};

/// A Radarr (v3) or Sonarr stub answering with key "secret": its profiles, movies or series.
async fn arr(movies: Value, series: Value) -> String {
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
    let app = Router::new()
        .route(
            "/api/v3/system/status",
            get(guarded(json!({ "appName": "Radarr", "version": "5.9.1" }))),
        )
        .route(
            "/api/v3/qualityprofile",
            get(guarded(
                json!([{ "id": 4, "name": "1080p" }, { "id": 7, "name": "Mine" }]),
            )),
        )
        .route("/api/v3/movie", get(guarded(movies)))
        .route("/api/v3/series", get(guarded(series)));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(axum::serve(listener, app).into_future());
    url
}

async fn wait_synced(state: &AppState) {
    state.connections.wait_idle().await;
}

#[tokio::test]
async fn the_arr_apps_monitored_titles_become_wanted() {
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
    let (movies_dir, shows_dir) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let movies = common::create_library(&app, &owner, "movies", movies_dir.path()).await["id"]
        .as_i64()
        .unwrap();
    let shows = common::create_library(&app, &owner, "shows", shows_dir.path()).await["id"]
        .as_i64()
        .unwrap();

    let url = arr(
        json!([
            { "title": "The Matrix", "year": 1999, "tmdbId": 603, "monitored": true, "qualityProfileId": 4 },
            { "title": "Unknown", "year": 2020, "tmdbId": 424242, "monitored": true, "qualityProfileId": 7 },
            { "title": "Ignored", "year": 2001, "tmdbId": 604, "monitored": false, "qualityProfileId": 4 },
        ]),
        json!([{ "title": "Breaking Bad", "tvdbId": 81189, "monitored": true, "qualityProfileId": 7,
                 "seasons": [{ "seasonNumber": 1, "monitored": false }] }]),
    )
    .await;

    // A wrong key: the test says so; the right one: the app and its version. The key never comes back.
    let created = call(&app, Method::POST, "/api/v1/integrations", Some(&owner),
        Some(json!({ "kind": "radarr", "url": format!("{url}/"), "secret": "wrong", "options": { "library_id": movies } }))).await;
    assert_eq!(created.status(), StatusCode::CREATED);
    let radarr = json(created).await;
    assert_eq!(radarr["secret_set"], true);
    assert!(radarr.get("secret").is_none());
    assert_eq!(radarr["url"], url, "no trailing slash");
    let id = radarr["id"].as_i64().unwrap();
    let test = json(
        call(
            &app,
            Method::POST,
            &format!("/api/v1/integrations/{id}/test"),
            Some(&owner),
            None,
        )
        .await,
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
    let test = json(
        call(
            &app,
            Method::POST,
            &format!("/api/v1/integrations/{id}/test"),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(test["app"], "Radarr 5.9.1");

    // Radarr: monitored movies are wanted (profile by name), unknown ones listed; twice is once.
    call(
        &app,
        Method::POST,
        &format!("/api/v1/integrations/{id}/sync"),
        Some(&owner),
        None,
    )
    .await;
    wait_synced(&state).await;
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
    assert_eq!(
        card[0]["last_result"]["counts"],
        json!({ "added": 1, "unmatched": 1 }),
        "{card}"
    );
    assert_eq!(
        card[0]["last_result"]["unmatched"],
        json!(["Unknown (2020)"])
    );
    let wanted: (String, Option<String>) = sqlx::query_as(
        "SELECT w.title, p.name FROM wanted w LEFT JOIN quality_profiles p ON p.id = w.quality_profile_id WHERE w.kind = 'movie'",
    )
    .fetch_one(&state.db)
    .await
    .unwrap();
    assert_eq!(wanted, ("The Matrix".into(), Some("1080p".into())));
    call(
        &app,
        Method::POST,
        &format!("/api/v1/integrations/{id}/sync"),
        Some(&owner),
        None,
    )
    .await;
    wait_synced(&state).await;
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
    assert_eq!(card[0]["last_result"]["counts"]["already"], 1);

    // Sonarr: the show by its TheTVDB id, with its unmonitored season off.
    let sonarr = json(call(&app, Method::POST, "/api/v1/integrations", Some(&owner),
        Some(json!({ "kind": "sonarr", "url": url, "secret": "secret", "options": { "library_id": shows } }))).await).await;
    call(
        &app,
        Method::POST,
        &format!("/api/v1/integrations/{}/sync", sonarr["id"]),
        Some(&owner),
        None,
    )
    .await;
    wait_synced(&state).await;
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

    // A person who isn't an admin sees nothing of it.
    let (_, sam) = common::create_user(&app, &owner, "sam", "user").await;
    let refused = call(&app, Method::GET, "/api/v1/integrations", Some(&sam), None).await;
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
    let created = json(call(&app, Method::POST, "/api/v1/integrations", Some(&owner),
        Some(json!({ "kind": "plex", "url": url, "secret": "owner-token", "options": { "plex_tv": url } }))).await).await;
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

    let sections = call(
        &app,
        Method::GET,
        &format!("/api/v1/integrations/{id}/sections"),
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(
        json(sections).await,
        json!([{ "key": "1", "title": "Films", "kind": "movie" }, { "key": "2", "title": "Series", "kind": "show" }])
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
