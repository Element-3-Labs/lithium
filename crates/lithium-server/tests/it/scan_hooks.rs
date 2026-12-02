//! When libraries are scanned: the webhook, quiet routine checks, no timers by default.

use crate::common;

use axum::body::Body;
use axum::http::{Method, Request, StatusCode};
use common::{call, create_library, json, setup_owner};
use lithium_server::build_router;
use serde_json::{Value, json};
use tower::ServiceExt;

fn touch(dir: &std::path::Path, name: &str) {
    let path = dir.join(name);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, vec![0u8; 4096]).unwrap();
}

async fn hook(app: &axum::Router, query: &str, bearer: Option<&str>) -> StatusCode {
    let mut request = Request::builder()
        .method(Method::POST)
        .uri(format!("/api/v1/hooks/scan{query}"));
    if let Some(token) = bearer {
        request = request.header("authorization", format!("Bearer {token}"));
    }
    app.clone()
        .oneshot(request.body(Body::empty()).unwrap())
        .await
        .unwrap()
        .status()
}

async fn movies(app: &axum::Router, token: &str, library: i64) -> usize {
    let uri = format!("/api/v1/libraries/{library}/items");
    let page = json(call(app, Method::GET, &uri, Some(token), None).await).await;
    page["items"].as_array().map_or(0, Vec::len)
}

#[tokio::test]
async fn the_webhook_needs_its_token_and_scans_only_what_it_names() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let media = tempfile::tempdir().unwrap();
    let library = create_library(&app, &owner, "movies", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;

    // Off until an admin makes it; a session token isn't the webhook's.
    assert_eq!(hook(&app, "", None).await, StatusCode::UNAUTHORIZED);
    assert_eq!(hook(&app, "", Some(&owner)).await, StatusCode::UNAUTHORIZED);
    let made = json(
        call(
            &app,
            Method::POST,
            "/api/v1/settings/scan-hook",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    let token = made["token"].as_str().unwrap().to_owned();
    let read = json(
        call(
            &app,
            Method::GET,
            "/api/v1/settings/scan-hook",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(read["enabled"], true);
    assert_eq!(
        hook(&app, "", Some("wrong")).await,
        StatusCode::UNAUTHORIZED
    );

    // A path inside the library: that folder is listed again and the new movie appears.
    touch(media.path(), "Dune (2021)/Dune (2021).mkv");
    let path = media.path().join("Dune (2021)");
    let query = format!(
        "?token={token}&path={}",
        urlencoding(&path.to_string_lossy())
    );
    assert_eq!(hook(&app, &query, None).await, StatusCode::ACCEPTED);
    tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    state.scanner.wait_idle(library).await;
    assert_eq!(movies(&app, &owner, library).await, 1);

    // Outside every library, climbing out with "..", or an unknown library: 404, nothing scanned.
    let outside = format!("?path={}", urlencoding("/etc"));
    assert_eq!(
        hook(&app, &outside, Some(&token)).await,
        StatusCode::NOT_FOUND
    );
    let climbing = format!(
        "?path={}",
        urlencoding(&format!("{}/../..", media.path().display()))
    );
    assert_eq!(
        hook(&app, &climbing, Some(&token)).await,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        hook(&app, "?library=999", Some(&token)).await,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        hook(&app, &format!("?library={library}"), Some(&token)).await,
        StatusCode::ACCEPTED
    );

    // Making a new one revokes the old; turning it off revokes it too.
    let renewed = json(
        call(
            &app,
            Method::POST,
            "/api/v1/settings/scan-hook",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(hook(&app, "", Some(&token)).await, StatusCode::UNAUTHORIZED);
    let renewed = renewed["token"].as_str().unwrap();
    assert_eq!(hook(&app, "", Some(renewed)).await, StatusCode::ACCEPTED);
    call(
        &app,
        Method::DELETE,
        "/api/v1/settings/scan-hook",
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(
        hook(&app, "", Some(renewed)).await,
        StatusCode::UNAUTHORIZED
    );
}

#[tokio::test]
async fn routine_checks_are_quiet_and_nothing_runs_on_a_timer() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let media = tempfile::tempdir().unwrap();
    touch(media.path(), "Up (2009)/Up (2009).mkv");
    let library = create_library(&app, &owner, "movies", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let uri = format!("/api/v1/libraries/{library}");
    let before =
        json(call(&app, Method::GET, &uri, Some(&owner), None).await).await["last_scan_at"].clone();

    // The scheduler starts, but a library already scanned isn't scanned again.
    state.scanner.start().await.unwrap();
    tokio::time::sleep(std::time::Duration::from_millis(500)).await;
    state.scanner.wait_idle(library).await;
    let after = json(call(&app, Method::GET, &uri, Some(&owner), None).await).await;
    assert_eq!(
        after["last_scan_at"], before,
        "no scan at start for a scanned library"
    );

    // A routine quick check of an unchanged library publishes nothing and never shows.
    let mut events = state.events.subscribe();
    state.scanner.request(library);
    let read = json(call(&app, Method::GET, &uri, Some(&owner), None).await).await;
    assert_eq!(read["scanning"], false);
    state.scanner.wait_idle(library).await;
    let mut seen = Vec::new();
    while let Ok(event) = events.try_recv() {
        let event: Value = serde_json::from_str(&event).unwrap();
        if event["type"] == "library.scan" {
            seen.push(event);
        }
    }
    assert!(seen.is_empty(), "quiet check published {seen:?}");

    // The optional interval: only the offered values.
    let bad = call(
        &app,
        Method::PATCH,
        &uri,
        Some(&owner),
        Some(json!({ "check_every_minutes": 7 })),
    )
    .await;
    assert_eq!(bad.status(), StatusCode::BAD_REQUEST);
    let set = json(
        call(
            &app,
            Method::PATCH,
            &uri,
            Some(&owner),
            Some(json!({ "check_every_minutes": 15 })),
        )
        .await,
    )
    .await;
    assert_eq!(set["check_every_minutes"], 15);
    let off = json(
        call(
            &app,
            Method::PATCH,
            &uri,
            Some(&owner),
            Some(json!({ "check_every_minutes": null })),
        )
        .await,
    )
    .await;
    assert_eq!(off["check_every_minutes"], Value::Null);
}

/// Percent-encodes a query value.
fn urlencoding(text: &str) -> String {
    text.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b'/' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}
