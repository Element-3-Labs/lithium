use crate::common;

use axum::http::{Method, StatusCode};
use common::{call, create_user, json, setup_owner};
use lithium_server::{build_router, logbuffer};
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;

/// The buffer layer as the process's subscriber, as `init_logging` installs it (once per process).
fn install_buffer() {
    let _ = tracing_subscriber::registry()
        .with(logbuffer::BufferLayer::new(&[
            logbuffer::global(),
            logbuffer::recent(),
        ]))
        .try_init();
}

#[tokio::test]
async fn users_get_versions_and_admins_also_get_logs() {
    install_buffer();
    let (state, _data) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (_, user) = create_user(&app, &owner, "mia", "user").await;

    tracing::warn!("a warning for the report");
    let response = call(&app, Method::GET, "/api/v1/diagnostics", Some(&owner), None).await;
    assert_eq!(response.status(), StatusCode::OK);
    let body = json(response).await;
    assert_eq!(body["version"], lithium_server::VERSION);
    assert_eq!(body["os"], std::env::consts::OS);
    let admin = &body["admin"];
    assert!(admin["stats"]["counts"]["users"].as_i64().unwrap() >= 2);
    assert!(admin["jobs"].is_object());
    assert!(
        admin["logs"]
            .as_array()
            .unwrap()
            .iter()
            .any(|l| l["message"] == "a warning for the report" && l["level"] == "WARN")
    );

    let body = json(call(&app, Method::GET, "/api/v1/diagnostics", Some(&user), None).await).await;
    assert_eq!(body["version"], lithium_server::VERSION);
    assert!(body["admin"].is_null(), "a user gets no logs: {body}");

    let anonymous = call(&app, Method::GET, "/api/v1/diagnostics", None, None).await;
    assert_eq!(anonymous.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn an_error_during_a_request_carries_its_request_id() {
    install_buffer();
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;

    // Without its database the server fails the request and logs an internal error.
    state.db.close().await;
    let response = call(&app, Method::GET, "/api/v1/me", Some(&owner), None).await;
    assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
    let id = response
        .headers()
        .get("x-request-id")
        .expect("x-request-id on the response")
        .to_str()
        .unwrap()
        .to_owned();
    assert!(!id.is_empty());
    let lines = logbuffer::global().last(logbuffer::CAPACITY);
    assert!(
        lines
            .iter()
            .any(|l| l.level == "ERROR" && l.request_id.as_deref() == Some(id.as_str())),
        "no error line with request id {id}: {lines:?}"
    );
}

#[tokio::test]
async fn admins_read_recent_lines_and_only_the_new_ones() {
    install_buffer();
    let (state, _data) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (_, user) = create_user(&app, &owner, "mia", "user").await;

    tracing::info!(library = "Films", "an info line for the logs page");
    let response = call(&app, Method::GET, "/api/v1/server/logs", Some(&owner), None).await;
    assert_eq!(response.status(), StatusCode::OK);
    let lines = json(response).await;
    let line = lines
        .as_array()
        .unwrap()
        .iter()
        .find(|l| l["message"] == "an info line for the logs page")
        .expect("the info line");
    assert_eq!(line["level"], "INFO");
    assert_eq!(line["fields"], "library=\"Films\"");

    let id = line["id"].as_u64().unwrap();
    let path = format!("/api/v1/server/logs?after={id}");
    let newer = json(call(&app, Method::GET, &path, Some(&owner), None).await).await;
    assert!(
        newer
            .as_array()
            .unwrap()
            .iter()
            .all(|l| l["id"].as_u64().unwrap() > id)
    );

    let refused = call(&app, Method::GET, "/api/v1/server/logs", Some(&user), None).await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);
}
