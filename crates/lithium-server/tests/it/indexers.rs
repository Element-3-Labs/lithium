use crate::common;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::Router;
use axum::extract::{Query, State};
use axum::http::{Method, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use common::{call, create_user, json, setup_owner};
use lithium_server::build_router;
use serde_json::json;

type Log = Arc<Mutex<Vec<HashMap<String, String>>>>;

const CAPS: &str = r#"<caps><searching><search available="yes" supportedParams="q"/>
<movie-search available="yes" supportedParams="q,imdbid"/><tv-search available="yes" supportedParams="q,season,ep,tvdbid"/></searching></caps>"#;

fn feed(items: &[(&str, &str, i64)]) -> String {
    let items: String = items
        .iter()
        .map(|(title, hash, seeders)| {
            format!(r#"<item><title>{title}</title><guid>{hash}</guid><link>http://x/{hash}.torrent</link><size>1000</size>
<torznab:attr name="seeders" value="{seeders}"/><torznab:attr name="infohash" value="{hash}"/></item>"#)
        })
        .collect();
    format!(
        r#"<rss xmlns:torznab="http://torznab.com/schemas/2015/feed"><channel>{items}</channel></rss>"#
    )
}

/// A Torznab endpoint at `/{name}/api` answering caps and searches; `key` is required.
async fn mock(log: Log) -> String {
    async fn api(
        State((log, name)): State<(Log, String)>,
        Query(q): Query<HashMap<String, String>>,
    ) -> axum::response::Response {
        if q.get("apikey").map(String::as_str) != Some("secret") {
            return (StatusCode::UNAUTHORIZED, "bad key").into_response();
        }
        log.lock().unwrap().push(q.clone());
        let body = match q.get("t").map(String::as_str) {
            Some("caps") => CAPS.to_owned(),
            _ if name == "a" => feed(&[
                ("The.Matrix.1999.1080p.BluRay.x264-GRP", "aaa", 50),
                ("The.Matrix.1999.2160p.WEB-DL.HEVC-GRP", "bbb", 10),
            ]),
            _ => feed(&[
                ("The.Matrix.1999.1080p.BluRay.x264-GRP", "aaa", 50),
                ("The.Matrix.1999.720p.HDTV.x264-OLD", "ccc", 5),
            ]),
        };
        (
            [(axum::http::header::CONTENT_TYPE, "application/rss+xml")],
            body,
        )
            .into_response()
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let app = Router::new()
        .route(
            "/a/api",
            get(api).with_state((Arc::clone(&log), "a".to_owned())),
        )
        .route("/b/api", get(api).with_state((log, "b".to_owned())));
    tokio::spawn(axum::serve(listener, app).into_future());
    base
}

async fn add(
    app: &Router,
    token: &str,
    body: serde_json::Value,
) -> (StatusCode, serde_json::Value) {
    let response = call(
        app,
        Method::POST,
        "/api/v1/indexers",
        Some(token),
        Some(body),
    )
    .await;
    let status = response.status();
    (status, json(response).await)
}

#[tokio::test]
async fn indexers_are_tested_and_their_keys_hidden() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let base = mock(Log::default()).await;

    let (status, indexer) = add(
        &app,
        &owner,
        json!({ "name": "A", "kind": "torznab", "url": format!("{base}/a"), "api_key": "secret" }),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(indexer["api_key_set"], true);
    assert!(
        indexer.get("api_key").is_none(),
        "the key is never returned"
    );
    assert!(indexer["last_error"].is_null());
    assert_eq!(indexer["caps"]["movie"], json!(["q", "imdbid"]));

    let (_, wrong) = add(&app, &owner, json!({ "name": "Wrong key", "kind": "torznab", "url": format!("{base}/a"), "api_key": "nope" })).await;
    assert!(
        wrong["last_error"].as_str().unwrap().contains("refused"),
        "{wrong}"
    );
    let uri = format!("/api/v1/indexers/{}", wrong["id"]);
    let fixed = json(
        call(
            &app,
            Method::PATCH,
            &uri,
            Some(&owner),
            Some(json!({ "api_key": "secret" })),
        )
        .await,
    )
    .await;
    assert!(fixed["last_error"].is_null());

    for bad in [
        json!({ "name": "x", "kind": "torznab", "url": "not a url" }),
        json!({ "name": "", "kind": "torznab", "url": "http://x" }),
    ] {
        assert_eq!(add(&app, &owner, bad).await.0, StatusCode::BAD_REQUEST);
    }
    let (_, kid) = create_user(&app, &owner, "kid", "user").await;
    assert_eq!(
        call(&app, Method::GET, "/api/v1/indexers", Some(&kid), None)
            .await
            .status(),
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn search_fans_out_merges_and_survives_a_dead_indexer() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let log = Log::default();
    let base = mock(Arc::clone(&log)).await;
    add(&app, &owner, json!({ "name": "A", "kind": "torznab", "url": format!("{base}/a"), "api_key": "secret", "priority": 10 })).await;
    add(
        &app,
        &owner,
        json!({ "name": "B", "kind": "torznab", "url": format!("{base}/b"), "api_key": "secret" }),
    )
    .await;
    let (_, dead) = add(
        &app,
        &owner,
        json!({ "name": "Dead", "kind": "torznab", "url": "http://127.0.0.1:9/x" }),
    )
    .await;

    let response = call(
        &app,
        Method::GET,
        "/api/v1/releases/search?kind=movie&imdb=tt0133093&q=The%20Matrix",
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let releases = json(response).await;
    let hashes: Vec<_> = releases
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["info_hash"].as_str().unwrap())
        .collect();
    assert_eq!(
        hashes,
        ["aaa", "bbb", "ccc"],
        "deduplicated and sorted by seeders"
    );
    assert_eq!(
        releases[0]["indexer"], "A",
        "the higher-priority indexer keeps the duplicate"
    );
    assert_eq!(releases[0]["info"]["resolution"], "1080p");
    let searches: Vec<_> = log
        .lock()
        .unwrap()
        .iter()
        .filter(|q| q.get("t").map(String::as_str) == Some("movie"))
        .cloned()
        .collect();
    assert!(
        searches
            .iter()
            .all(|q| q.get("imdbid").map(String::as_str) == Some("0133093")),
        "searched by IMDb id"
    );

    let indexers =
        json(call(&app, Method::GET, "/api/v1/indexers", Some(&owner), None).await).await;
    let dead = indexers
        .as_array()
        .unwrap()
        .iter()
        .find(|i| i["id"] == dead["id"])
        .unwrap();
    assert!(
        dead["last_error"].as_str().unwrap().contains("reach"),
        "{dead}"
    );

    let response = call(
        &app,
        Method::GET,
        "/api/v1/releases/search",
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn quality_profiles_and_decisions_in_search() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;

    let profiles = json(
        call(
            &app,
            Method::GET,
            "/api/v1/quality-profiles",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    let names: Vec<_> = profiles
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["name"].as_str().unwrap())
        .collect();
    assert_eq!(
        names,
        ["Any HD", "1080p", "4K", "Music: Lossless", "Music: Any"]
    );
    let any_hd = profiles[0]["id"].clone();
    let media = tempfile::tempdir().unwrap();
    let library = common::create_library(&app, &owner, "movies", media.path()).await;
    assert_eq!(
        library["quality_profile_id"], any_hd,
        "new libraries use the first profile"
    );

    // A strict profile: 1080p Blu-ray only, French or English.
    let body = json!({ "name": "Strict", "qualities": ["bluray-1080p"], "cutoff": "bluray-1080p", "languages": ["fre", "eng"], "min_seeders": 20 });
    let response = call(
        &app,
        Method::POST,
        "/api/v1/quality-profiles",
        Some(&owner),
        Some(body.clone()),
    )
    .await;
    assert_eq!(response.status(), StatusCode::CREATED);
    let strict = json(response).await;
    assert_eq!(
        call(
            &app,
            Method::POST,
            "/api/v1/quality-profiles",
            Some(&owner),
            Some(body)
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );
    for bad in [
        json!({ "name": "x", "qualities": ["nope"], "cutoff": "nope" }),
        json!({ "name": "x", "qualities": ["webdl-1080p"], "cutoff": "bluray-1080p" }),
        json!({ "name": "x", "qualities": ["webdl-1080p"], "cutoff": "webdl-1080p", "languages": ["french"] }),
    ] {
        let response = call(
            &app,
            Method::POST,
            "/api/v1/quality-profiles",
            Some(&owner),
            Some(bad),
        )
        .await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    }

    let base = mock(Log::default()).await;
    add(
        &app,
        &owner,
        json!({ "name": "A", "kind": "torznab", "url": format!("{base}/a"), "api_key": "secret" }),
    )
    .await;
    add(
        &app,
        &owner,
        json!({ "name": "B", "kind": "torznab", "url": format!("{base}/b"), "api_key": "secret" }),
    )
    .await;
    let uri = format!(
        "/api/v1/releases/search?q=The%20Matrix&profile={}",
        strict["id"]
    );
    let found = json(call(&app, Method::GET, &uri, Some(&owner), None).await).await;
    let decisions: Vec<_> = found
        .as_array()
        .unwrap()
        .iter()
        .map(|r| {
            (
                r["info_hash"].as_str().unwrap().to_owned(),
                r["decision"]["accepted"].as_bool().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        decisions[0],
        ("aaa".to_owned(), true),
        "the accepted release comes first"
    );
    assert!(decisions[1..].iter().all(|(_, accepted)| !accepted));
    let rejected = found
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["info_hash"] == "bbb")
        .unwrap();
    assert!(
        rejected["decision"]["rejections"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r.as_str().unwrap().starts_with("Not an allowed quality"))
    );

    // In use: can't be removed.
    let uri = format!("/api/v1/quality-profiles/{any_hd}");
    assert_eq!(
        call(&app, Method::DELETE, &uri, Some(&owner), None)
            .await
            .status(),
        StatusCode::CONFLICT
    );
    let uri = format!("/api/v1/quality-profiles/{}", strict["id"]);
    assert_eq!(
        call(&app, Method::DELETE, &uri, Some(&owner), None)
            .await
            .status(),
        StatusCode::NO_CONTENT
    );
}
