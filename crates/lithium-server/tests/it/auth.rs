use crate::common;

use axum::body::Body;
use axum::http::{Method, Request, StatusCode, header};
use common::{PASSWORD, call, get, json, login, me_status, setup_owner};
use lithium_server::build_router;
use serde_json::json;
use tower::ServiceExt;

#[tokio::test]
async fn setup_runs_once() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);

    assert_eq!(
        json(get(&app, "/api/v1/setup").await).await["needs_setup"],
        true
    );
    let token = setup_owner(&app).await;
    assert_eq!(
        json(get(&app, "/api/v1/setup").await).await["needs_setup"],
        false
    );

    let me = json(call(&app, Method::GET, "/api/v1/me", Some(&token), None).await).await;
    assert_eq!(me["role"], "owner");
    assert_eq!(me["username"], "owner");

    let again = json!({ "username": "eve", "display_name": "Eve", "password": PASSWORD });
    let response = call(&app, Method::POST, "/api/v1/setup", None, Some(again)).await;
    assert_eq!(response.status(), StatusCode::CONFLICT);
}

#[tokio::test]
async fn concurrent_setup_creates_one_owner() {
    let (state, _dir) = common::state().await;
    let db = state.db.clone();
    let app = build_router(state, None);

    let attempts = (0..5).map(|i| {
        let app = app.clone();
        let body =
            json!({ "username": format!("owner{i}"), "display_name": "O", "password": PASSWORD });
        tokio::spawn(async move {
            call(&app, Method::POST, "/api/v1/setup", None, Some(body))
                .await
                .status()
        })
    });
    let mut created = 0;
    for attempt in attempts {
        match attempt.await.unwrap() {
            StatusCode::OK => created += 1,
            status => assert_eq!(status, StatusCode::CONFLICT),
        }
    }
    assert_eq!(created, 1);
    let (users,): (i64,) = sqlx::query_as("SELECT count(*) FROM users")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(users, 1);
}

#[tokio::test]
async fn setup_validates_input() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let cases = [
        (
            json!({ "username": "owner", "display_name": "O", "password": "1234567" }),
            "password",
        ),
        (
            json!({ "username": "bad name", "display_name": "O", "password": PASSWORD }),
            "username",
        ),
        (
            json!({ "username": "owner", "display_name": " ", "password": PASSWORD }),
            "display_name",
        ),
    ];
    for (body, field) in cases {
        let response = call(&app, Method::POST, "/api/v1/setup", None, Some(body)).await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{field}");
        let detail = json(response).await["detail"].as_str().unwrap().to_owned();
        assert!(detail.contains(field), "{detail}");
    }
    let malformed = Request::post("/api/v1/setup")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from("{not json"))
        .unwrap();
    let response = app.clone().oneshot(malformed).await.unwrap();
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    assert_eq!(
        response.headers()[header::CONTENT_TYPE],
        "application/problem+json"
    );
}

#[tokio::test]
async fn login_sets_cookie_and_cookie_authenticates() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    setup_owner(&app).await;

    let body = json!({ "username": "OWNER", "password": PASSWORD, "device_name": "Laptop" });
    let response = call(&app, Method::POST, "/api/v1/auth/login", None, Some(body)).await;
    assert_eq!(response.status(), StatusCode::OK);
    let cookie = response.headers()[header::SET_COOKIE]
        .to_str()
        .unwrap()
        .to_owned();
    assert!(
        cookie.contains("HttpOnly") && cookie.contains("SameSite=Strict"),
        "{cookie}"
    );
    let session = json(response).await;
    assert_eq!(session["user"]["username"], "owner");
    assert!(cookie.starts_with(&format!(
        "lithium_session={}",
        session["token"].as_str().unwrap()
    )));

    let pair = cookie.split(';').next().unwrap();
    let request = Request::get("/api/v1/me")
        .header(header::COOKIE, pair)
        .body(Body::empty())
        .unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
}

#[tokio::test]
async fn wrong_password_and_unknown_user_look_the_same() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    setup_owner(&app).await;

    let mut bodies = Vec::new();
    for username in ["owner", "nobody"] {
        let body = json!({ "username": username, "password": "wrong password" });
        let response = call(&app, Method::POST, "/api/v1/auth/login", None, Some(body)).await;
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
        bodies.push(common::text(response).await);
    }
    assert_eq!(bodies[0], bodies[1]);
}

#[tokio::test]
async fn private_endpoints_require_auth_and_public_ones_do_not() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);

    for uri in [
        "/api/v1/me",
        "/api/v1/users",
        "/api/v1/me/devices",
        "/api/v1/events",
    ] {
        let response = get(&app, uri).await;
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED, "{uri}");
        assert_eq!(
            response.headers()[header::CONTENT_TYPE],
            "application/problem+json"
        );
    }
    let bogus = call(&app, Method::GET, "/api/v1/me", Some("lit_bogus"), None).await;
    assert_eq!(bogus.status(), StatusCode::UNAUTHORIZED);

    for uri in ["/api/v1/health", "/api/v1/openapi.json", "/api/v1/setup"] {
        assert_eq!(get(&app, uri).await.status(), StatusCode::OK, "{uri}");
    }
}

#[tokio::test]
async fn logout_revokes_the_token_and_clears_the_cookie() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let token = setup_owner(&app).await;

    let response = call(
        &app,
        Method::POST,
        "/api/v1/auth/logout",
        Some(&token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    assert!(
        response.headers()[header::SET_COOKIE]
            .to_str()
            .unwrap()
            .contains("Max-Age=0")
    );
    assert_eq!(me_status(&app, &token).await, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn sign_in_is_throttled_after_ten_failures() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    setup_owner(&app).await;
    let attempt = |password: &str| {
        let body = json!({ "username": "owner", "password": password });
        call(&app, Method::POST, "/api/v1/auth/login", None, Some(body))
    };

    // Success resets the counter.
    for _ in 0..9 {
        assert_eq!(
            attempt("wrong password").await.status(),
            StatusCode::UNAUTHORIZED
        );
    }
    assert_eq!(attempt(PASSWORD).await.status(), StatusCode::OK);

    for _ in 0..10 {
        assert_eq!(
            attempt("wrong password").await.status(),
            StatusCode::UNAUTHORIZED
        );
    }
    let blocked = attempt(PASSWORD).await;
    assert_eq!(blocked.status(), StatusCode::TOO_MANY_REQUESTS);
    let retry_after: u64 = blocked.headers()[header::RETRY_AFTER]
        .to_str()
        .unwrap()
        .parse()
        .unwrap();
    assert!(retry_after > 0 && retry_after <= 900);
}

#[tokio::test]
async fn devices_can_be_listed_and_revoked() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let laptop = setup_owner(&app).await;
    let tv = login(&app, "owner", PASSWORD).await;

    let devices =
        json(call(&app, Method::GET, "/api/v1/me/devices", Some(&laptop), None).await).await;
    let devices = devices.as_array().unwrap();
    assert_eq!(devices.len(), 2);
    assert_eq!(devices.iter().filter(|d| d["current"] == true).count(), 1);
    let tv_id = devices.iter().find(|d| d["current"] == false).unwrap()["id"]
        .as_i64()
        .unwrap();

    let uri = format!("/api/v1/me/devices/{tv_id}");
    let response = call(&app, Method::DELETE, &uri, Some(&laptop), None).await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    assert_eq!(me_status(&app, &tv).await, StatusCode::UNAUTHORIZED);
    assert_eq!(me_status(&app, &laptop).await, StatusCode::OK);
}

#[tokio::test]
async fn other_users_devices_are_not_found() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (_, kid) = common::create_user(&app, &owner, "kid", "user").await;

    let devices =
        json(call(&app, Method::GET, "/api/v1/me/devices", Some(&owner), None).await).await;
    let owner_device = devices[0]["id"].as_i64().unwrap();
    let uri = format!("/api/v1/me/devices/{owner_device}");
    let response = call(&app, Method::DELETE, &uri, Some(&kid), None).await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
    assert_eq!(me_status(&app, &owner).await, StatusCode::OK);

    let response = call(
        &app,
        Method::DELETE,
        "/api/v1/me/devices/abc",
        Some(&kid),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn password_change_signs_out_other_devices() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let laptop = setup_owner(&app).await;
    let tv = login(&app, "owner", PASSWORD).await;

    let wrong = json!({ "current_password": "not it at all", "new_password": "a new password" });
    let response = call(
        &app,
        Method::PUT,
        "/api/v1/me/password",
        Some(&laptop),
        Some(wrong),
    )
    .await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);

    let change = json!({ "current_password": PASSWORD, "new_password": "a new password" });
    let response = call(
        &app,
        Method::PUT,
        "/api/v1/me/password",
        Some(&laptop),
        Some(change),
    )
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    assert_eq!(me_status(&app, &tv).await, StatusCode::UNAUTHORIZED);
    assert_eq!(me_status(&app, &laptop).await, StatusCode::OK);
    login(&app, "owner", "a new password").await;
}

#[tokio::test]
async fn users_can_rename_themselves() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let token = setup_owner(&app).await;
    let body = json!({ "display_name": "  The Boss " });
    let me = json(call(&app, Method::PATCH, "/api/v1/me", Some(&token), Some(body)).await).await;
    assert_eq!(me["display_name"], "The Boss");
}

#[tokio::test]
async fn ui_preferences_are_stored_per_user() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let token = setup_owner(&app).await;
    let me = json(call(&app, Method::GET, "/api/v1/me", Some(&token), None).await).await;
    assert_eq!(
        (me["advanced"].as_bool(), me["setup_dismissed"].as_bool()),
        (Some(false), Some(false))
    );

    let body = json!({ "advanced": true });
    let me = json(call(&app, Method::PATCH, "/api/v1/me", Some(&token), Some(body)).await).await;
    assert_eq!(me["advanced"], true);
    assert_eq!(me["display_name"], "Owner", "other fields untouched");

    let other_device = login(&app, "owner", PASSWORD).await;
    let me = json(call(&app, Method::GET, "/api/v1/me", Some(&other_device), None).await).await;
    assert_eq!(me["advanced"], true, "follows the user to other devices");
}

async fn login_with(app: &axum::Router, user_agent: &str, previous: Option<&str>) -> String {
    let mut request = axum::http::Request::builder()
        .method(Method::POST)
        .uri("/api/v1/auth/login")
        .header(axum::http::header::CONTENT_TYPE, "application/json")
        .header(axum::http::header::USER_AGENT, user_agent);
    if let Some(token) = previous {
        request = request.header(
            axum::http::header::COOKIE,
            format!("lithium_session={token}"),
        );
    }
    let body = serde_json::json!({ "username": "owner", "password": common::PASSWORD }).to_string();
    let response = tower::ServiceExt::oneshot(
        app.clone(),
        request.body(axum::body::Body::from(body)).unwrap(),
    )
    .await
    .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    json(response).await["token"].as_str().unwrap().to_owned()
}

const CHROME_MAC: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[tokio::test]
async fn signing_in_again_replaces_the_browser_session_and_names_it() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let setup = setup_owner(&app).await;
    let first = login_with(&app, CHROME_MAC, None).await;
    let again = login_with(&app, CHROME_MAC, Some(&first)).await;
    assert_eq!(
        common::me_status(&app, &first).await,
        StatusCode::UNAUTHORIZED,
        "replaced"
    );
    let devices =
        json(call(&app, Method::GET, "/api/v1/me/devices", Some(&again), None).await).await;
    let names: Vec<_> = devices
        .as_array()
        .unwrap()
        .iter()
        .map(|d| d["name"].as_str().unwrap().to_owned())
        .collect();
    assert_eq!(names.iter().filter(|n| *n == "Chrome on macOS").count(), 1);
    assert_eq!(
        names.len(),
        2,
        "the setup session and one Chrome session: {names:?}"
    );

    // Sign out everywhere else.
    let response = call(
        &app,
        Method::DELETE,
        "/api/v1/me/devices",
        Some(&again),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    assert_eq!(
        common::me_status(&app, &setup).await,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(common::me_status(&app, &again).await, StatusCode::OK);
}

#[tokio::test]
async fn idle_sessions_expire() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;
    let other = common::login(&app, "owner", common::PASSWORD).await;
    sqlx::query("UPDATE sessions SET last_used_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-91 days') WHERE token_hash = ?")
        .bind(lithium_server::auth::token_hash(&token))
        .execute(&state.db)
        .await
        .unwrap();
    assert_eq!(
        common::me_status(&app, &token).await,
        StatusCode::UNAUTHORIZED
    );
    let (left,): (i64,) = sqlx::query_as("SELECT count(*) FROM sessions")
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(left, 1, "the expired session is removed");
    assert_eq!(common::me_status(&app, &other).await, StatusCode::OK);
    assert_eq!(
        lithium_server::auth::remove_expired_sessions(&state.db)
            .await
            .unwrap(),
        0
    );
}
