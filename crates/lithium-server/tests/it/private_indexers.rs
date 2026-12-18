use crate::common;

use std::sync::{Arc, Mutex};

use axum::Router;
use axum::http::{HeaderMap, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use common::{call, json, setup_owner};
use lithium_server::acquire::access::Auth;
use lithium_server::acquire::torrents::resolve_link;
use lithium_server::build_router;
use serde_json::{Value, json};

type Log = Arc<Mutex<Vec<String>>>;

const CAPS: &str =
    r#"<caps><searching><search available="yes" supportedParams="q"/></searching></caps>"#;

fn header<'a>(headers: &'a HeaderMap, name: &str) -> &'a str {
    headers
        .get(name)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
}

/// A private tracker behind Basic auth and a session cookie, with an anti-bot challenge in front.
async fn tracker(log: Log, other: String) -> String {
    let passed = |headers: &HeaderMap| {
        header(headers, "cookie").contains("cf_clearance=ok")
            && header(headers, "user-agent") == "SolverBrowser/1"
    };
    let signed_in = |headers: &HeaderMap| {
        // "alex:pw"
        header(headers, "authorization") == "Basic YWxleDpwdw=="
            && header(headers, "cookie").contains("uid=1")
    };
    let api_log = Arc::clone(&log);
    let api = move |headers: HeaderMap| {
        let log = Arc::clone(&api_log);
        async move {
            if !passed(&headers) {
                log.lock().unwrap().push("challenged".into());
                return (
                    StatusCode::FORBIDDEN,
                    [("cf-mitigated", "challenge"), ("server", "cloudflare")],
                    "<title>Just a moment...</title>",
                )
                    .into_response();
            }
            if !signed_in(&headers) {
                return StatusCode::UNAUTHORIZED.into_response();
            }
            log.lock().unwrap().push("api".into());
            CAPS.into_response()
        }
    };
    let file = move |headers: HeaderMap| async move {
        if passed(&headers) && signed_in(&headers) {
            b"d4:infod4:name1:xee".to_vec().into_response()
        } else {
            StatusCode::UNAUTHORIZED.into_response()
        }
    };
    let elsewhere = move || {
        let other = other.clone();
        async move {
            (
                StatusCode::FOUND,
                [("location", format!("{other}/x.torrent"))],
            )
                .into_response()
        }
    };
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let app = Router::new()
        .route("/api", get(api))
        .route("/dl/1.torrent", get(file))
        .route("/dl/moved", get(elsewhere));
    tokio::spawn(axum::serve(listener, app).into_future());
    base
}

/// Another site a feed may link to: it records what credentials reached it.
async fn other_site(log: Log) -> String {
    let file = move |headers: HeaderMap| {
        let log = Arc::clone(&log);
        async move {
            log.lock().unwrap().push(format!(
                "auth={} cookie={}",
                header(&headers, "authorization"),
                header(&headers, "cookie")
            ));
            b"d4:infod4:name1:yee".to_vec().into_response()
        }
    };
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(axum::serve(listener, Router::new().route("/x.torrent", get(file))).into_future());
    base
}

/// A FlareSolverr-compatible solver.
async fn solver(log: Log) -> String {
    let solve = move |body: axum::Json<Value>| {
        let log = Arc::clone(&log);
        async move {
            log.lock().unwrap().push(format!(
                "solve {}",
                body["url"].as_str().unwrap_or_default()
            ));
            axum::Json(json!({
                "status": "ok",
                "message": "",
                "solution": { "cookies": [{ "name": "cf_clearance", "value": "ok" }], "userAgent": "SolverBrowser/1" }
            }))
            .into_response()
        }
    };
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(axum::serve(listener, Router::new().route("/v1", post(solve))).into_future());
    base
}

async fn send(
    app: &Router,
    token: &str,
    method: Method,
    uri: &str,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let response: Response = call(app, method, uri, Some(token), body).await;
    let status = response.status();
    (status, json(response).await)
}

#[tokio::test]
async fn private_indexers_use_credentials_and_a_challenge_solver() {
    let tracker_log = Log::default();
    let other_log = Log::default();
    let solver_log = Log::default();
    let other = other_site(Arc::clone(&other_log)).await;
    let tracker = tracker(Arc::clone(&tracker_log), other.clone()).await;
    let solver = solver(Arc::clone(&solver_log)).await;

    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;

    let indexer = json!({
        "name": "Private", "kind": "torznab", "url": format!("{tracker}/api"),
        "username": "alex", "password": "pw", "cookie": "uid=1",
        "seed_ratio": 1.0, "seed_minutes": 4320
    });
    let (status, created) = send(
        &app,
        &token,
        Method::POST,
        "/api/v1/indexers",
        Some(indexer),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{created}");
    assert_eq!(created["username"], "alex");
    assert_eq!(created["password_set"], true);
    assert_eq!(created["cookie_set"], true);
    assert!(created.get("password").is_none() && created.get("cookie").is_none());
    assert_eq!(created["seed_minutes"], 4320);
    // Without a solver, the challenge is reported as such.
    assert!(
        created["last_error"]
            .as_str()
            .unwrap()
            .contains("challenge solver"),
        "{created}"
    );

    let (status, _) = send(
        &app,
        &token,
        Method::PUT,
        "/api/v1/settings/indexers",
        Some(json!({ "solver_url": "ftp://nope" })),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, settings) = send(
        &app,
        &token,
        Method::PUT,
        "/api/v1/settings/indexers",
        Some(json!({ "solver_url": solver })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(settings["solver_url"], solver);

    let test = format!("/api/v1/indexers/{}/test", created["id"]);
    let (_, result) = send(&app, &token, Method::POST, &test, None).await;
    assert_eq!(result["ok"], true, "{result}");
    let (_, result) = send(&app, &token, Method::POST, &test, None).await;
    assert_eq!(result["ok"], true, "{result}");
    assert_eq!(
        solver_log.lock().unwrap().len(),
        1,
        "the clearance is reused: {:?}",
        solver_log.lock().unwrap()
    );
    assert!(solver_log.lock().unwrap()[0].starts_with(&format!("solve {tracker}/api")));

    // .torrent links: credentials on the tracker's host only, even after a redirect.
    let auth = Auth::load(&state.db, created["id"].as_i64().unwrap())
        .await
        .unwrap()
        .unwrap();
    let solver_url = Some(solver.as_str());
    let (_, file) = resolve_link(&format!("{tracker}/dl/1.torrent"), Some(&auth), solver_url)
        .await
        .unwrap();
    assert_eq!(&file.unwrap()[..], b"d4:infod4:name1:xee");
    resolve_link(&format!("{other}/x.torrent"), Some(&auth), solver_url)
        .await
        .unwrap();
    resolve_link(&format!("{tracker}/dl/moved"), Some(&auth), solver_url)
        .await
        .unwrap();
    assert_eq!(
        *other_log.lock().unwrap(),
        ["auth= cookie=", "auth= cookie="],
        "nothing leaks to another host"
    );

    // Seeding rules can be cleared back to the global setting; credentials too.
    let uri = format!("/api/v1/indexers/{}", created["id"]);
    let (_, updated) = send(
        &app,
        &token,
        Method::PATCH,
        &uri,
        Some(json!({ "seed_ratio": null, "username": "" })),
    )
    .await;
    assert!(updated["seed_ratio"].is_null(), "{updated}");
    assert_eq!(updated["seed_minutes"], 4320);
    assert_eq!(updated["password_set"], false, "no user, no password");

    // Its own sharing: either limit, leaving the list, an upload cap; null goes back to the
    // Downloads settings, and a cap out of range is refused.
    assert_eq!(updated["seed_both"], true, "existing rules need both");
    assert!(updated["remove_when_done"].is_null() && updated["upload_limit"].is_null());
    let (_, shared) = send(
        &app,
        &token,
        Method::PATCH,
        &uri,
        Some(json!({ "seed_both": false, "remove_when_done": true, "upload_limit": 100 })),
    )
    .await;
    assert_eq!(shared["seed_both"], false, "{shared}");
    assert_eq!(shared["remove_when_done"], true);
    assert_eq!(shared["upload_limit"], 100);
    let (_, kept) = send(
        &app,
        &token,
        Method::PATCH,
        &uri,
        Some(json!({ "name": "Renamed" })),
    )
    .await;
    assert_eq!(kept["upload_limit"], 100, "untouched when not sent");
    let (_, cleared) = send(
        &app,
        &token,
        Method::PATCH,
        &uri,
        Some(json!({ "remove_when_done": null, "upload_limit": 0 })),
    )
    .await;
    assert!(cleared["remove_when_done"].is_null(), "{cleared}");
    assert!(cleared["upload_limit"].is_null(), "0 is no cap");
    let (status, _) = send(
        &app,
        &token,
        Method::PATCH,
        &uri,
        Some(json!({ "upload_limit": -5 })),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) = send(
        &app,
        &token,
        Method::PATCH,
        &uri,
        Some(json!({ "cookie": "a=1\r\nX-Injected: 1" })),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}
