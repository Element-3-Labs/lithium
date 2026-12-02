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
