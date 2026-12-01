use crate::common;

use axum::Router;
use axum::body::Body;
use axum::http::{Method, Request, StatusCode};
use common::{call, json, setup_owner};
use http_body_util::BodyExt;
use lithium_server::{AppState, build_router};
use serde_json::json;
use tempfile::TempDir;

/// A server whose remote access stays on loopback, with no relays.
async fn server() -> (Router, AppState, String, TempDir) {
    let (mut state, dir) = common::state().await;
    state.remote_network.offline = true;
    let app = build_router(state.clone(), None);
    state.remote.set_app(app.clone());
    let token = setup_owner(&app).await;
    let response = call(
        &app,
        Method::PUT,
        "/api/v1/settings/remote",
        Some(&token),
        Some(json!({ "enabled": true })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    (app, state, token, dir)
}

async fn body(
    response: axum::http::Response<hyper::body::Incoming>,
) -> (StatusCode, serde_json::Value) {
    let status = response.status();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    (status, serde_json::from_slice(&bytes).unwrap_or_default())
}

#[tokio::test]
async fn servers_reach_each_other_by_key_over_iroh() {
    let (app_a, a, token_a, _a) = server().await;
    let (app_b, b, token_b, _b) = server().await;

    let status =
        json(call(&app_a, Method::GET, "/api/v1/remote", Some(&token_a), None).await).await;
    assert_eq!(status["enabled"], true);
    assert_eq!(status["node_id"], a.identity.public_key.as_str());
    assert!(status["error"].is_null(), "{status}");
    assert!(
        !status["addresses"].as_array().unwrap().is_empty(),
        "{status}"
    );

    let b_addr = b.remote.addr().await.unwrap();
    assert_eq!(
        b_addr.id.to_z32(),
        b.identity.public_key,
        "the iroh node id is the server key"
    );
    let health = Request::get("/api/v1/health").body(Body::empty()).unwrap();
    let (code, payload) = body(a.remote.request(b_addr.clone(), health).await.unwrap()).await;
    assert_eq!(code, StatusCode::OK);
    assert_eq!(
        payload["server_id"],
        b.identity.server_id.as_str(),
        "{payload}"
    );

    let me = Request::get("/api/v1/me").body(Body::empty()).unwrap();
    let (code, _) = body(a.remote.request(b_addr.clone(), me).await.unwrap()).await;
    assert_eq!(
        code,
        StatusCode::UNAUTHORIZED,
        "auth is the same as on the LAN"
    );

    // B turns remote access off: A can't reach it any more.
    let response = call(
        &app_b,
        Method::PUT,
        "/api/v1/settings/remote",
        Some(&token_b),
        Some(json!({ "enabled": false })),
    )
    .await;
    assert_eq!(json(response).await["enabled"], false);
    let health = Request::get("/api/v1/health").body(Body::empty()).unwrap();
    let reached = tokio::time::timeout(
        std::time::Duration::from_secs(3),
        a.remote.request(b_addr, health),
    )
    .await;
    assert!(!matches!(reached, Ok(Ok(_))), "B no longer answers");
}

#[tokio::test]
async fn remote_settings_are_validated_and_admin_only() {
    let (app, _state, token, _dir) = server().await;
    let response = call(
        &app,
        Method::PUT,
        "/api/v1/settings/remote",
        Some(&token),
        Some(json!({ "relay": "http://relay.example" })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    let response = call(
        &app,
        Method::PUT,
        "/api/v1/settings/remote",
        Some(&token),
        Some(json!({ "relay": "https://relay.example.com" })),
    )
    .await;
    assert_eq!(
        json(response).await["custom_relay"],
        "https://relay.example.com"
    );
    let (_, user) = common::create_user(&app, &token, "sam", "user").await;
    let response = call(&app, Method::GET, "/api/v1/remote", Some(&user), None).await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
}
