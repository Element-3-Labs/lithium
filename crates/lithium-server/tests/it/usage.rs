use crate::common;

use std::collections::BTreeSet;
use std::sync::{Arc, Mutex};

use axum::Router;
use axum::http::{Method, StatusCode};
use chrono::{DateTime, TimeDelta, Utc};
use common::{call, create_user, json, setup_owner};
use lithium_server::{AppState, build_router, usage};
use serde_json::{Value, json};

const KINDS: [&str; 7] = [
    "tv", "desktop", "phone", "tablet", "browser", "other", "total",
];

/// A stand-in for lithium.stream's endpoint: keeps each body, answers `status`.
async fn stand_in(status: StatusCode) -> (String, Arc<Mutex<Vec<Value>>>) {
    let got = Arc::new(Mutex::new(Vec::new()));
    let kept = Arc::clone(&got);
    let app = Router::new().route(
        "/api/usage",
        axum::routing::post(move |axum::Json(body): axum::Json<Value>| {
            let kept = Arc::clone(&kept);
            async move {
                kept.lock().unwrap().push(body);
                status
            }
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/api/usage", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (url, got)
}

fn at(day: &str) -> DateTime<Utc> {
    format!("{day}T12:00:00Z").parse().unwrap()
}

/// A device session named `name`, last used at `when`.
async fn device(state: &AppState, name: &str, when: DateTime<Utc>) {
    let user: i64 = sqlx::query_scalar("SELECT id FROM users LIMIT 1")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let used = when.format("%Y-%m-%dT%H:%M:%SZ").to_string();
    sqlx::query(
        "INSERT INTO sessions (user_id, name, token_hash, created_at, last_used_at) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(user)
    .bind(name)
    .bind(format!("hash-{name}-{used}"))
    .bind(&used)
    .bind(&used)
    .execute(&state.db)
    .await
    .unwrap();
}

/// A server with an owner and no device sessions (setup's own goes: tests set their own times).
async fn quiet() -> (AppState, tempfile::TempDir) {
    let (_app, state, _owner, dir) = app().await;
    sqlx::query("DELETE FROM sessions")
        .execute(&state.db)
        .await
        .unwrap();
    (state, dir)
}

async fn app() -> (Router, AppState, String, tempfile::TempDir) {
    let (state, dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    (app, state, owner, dir)
}

fn keys(body: &Value) -> BTreeSet<String> {
    body.as_object().unwrap().keys().cloned().collect()
}

#[tokio::test]
async fn the_count_has_only_the_agreed_fields_and_buckets() {
    let (state, _dir) = quiet().await;
    let now = at("2026-12-14");
    for name in [
        "Android TV",
        "LG TV",
        "iPhone",
        "iPad",
        "Desktop app",
        "Chrome on macOS",
        "curl",
    ] {
        device(&state, name, now - TimeDelta::hours(2)).await;
    }
    // Used 10 days ago: in the month's numbers only; 40 days ago: in neither.
    device(&state, "Samsung TV", now - TimeDelta::days(10)).await;
    device(&state, "Xbox", now - TimeDelta::days(40)).await;

    let body = usage::payload(&state, now).await.unwrap();
    let mut expected: BTreeSet<String> = [
        "version",
        "os",
        "install",
        "first_this_week",
        "first_this_month",
    ]
    .map(String::from)
    .into();
    for prefix in ["apps", "apps_month"] {
        for kind in KINDS {
            expected.insert(format!("{prefix}_{kind}"));
        }
    }
    assert_eq!(keys(&body), expected);
    assert_eq!(body["version"], lithium_server::VERSION);
    assert!(["macos", "linux", "windows", "other"].contains(&body["os"].as_str().unwrap()));
    assert!(
        ["desktop", "server-app", "docker", "self", "manual"]
            .contains(&body["install"].as_str().unwrap())
    );
    for (key, n) in [
        ("apps_tv", 2),
        ("apps_phone", 1),
        ("apps_tablet", 1),
        ("apps_desktop", 1),
        ("apps_browser", 1),
        ("apps_other", 1),
        ("apps_total", 7),
        ("apps_month_tv", 3),
        ("apps_month_total", 8),
    ] {
        assert_eq!(body[key], n, "{key}");
    }
    // Nothing that tells this server apart: no key, id or name.
    assert!(!body.to_string().contains(&state.identity.public_key));
    assert!(
        !keys(&body)
            .iter()
            .any(|k| k.contains("id") || k.contains("name"))
    );
}

#[tokio::test]
async fn sends_once_a_day_and_marks_the_first_of_each_week_and_month() {
    let (state, _dir) = quiet().await;
    let (url, got) = stand_in(StatusCode::NO_CONTENT).await;
    // Monday 14 December 2026, twice.
    assert!(usage::tick(&state, &url, at("2026-12-14")).await.unwrap());
    let later = at("2026-12-14") + TimeDelta::hours(5);
    assert!(!usage::tick(&state, &url, later).await.unwrap());
    // Tuesday: same week and month.
    assert!(usage::tick(&state, &url, at("2026-12-15")).await.unwrap());
    // Next Monday: a new week.
    assert!(usage::tick(&state, &url, at("2026-12-21")).await.unwrap());
    // Friday 1 January 2027: a new month, and ISO week 53 of 2026, a new week.
    assert!(usage::tick(&state, &url, at("2027-01-01")).await.unwrap());
    // Sunday 3 January: still week 53, still January.
    assert!(usage::tick(&state, &url, at("2027-01-03")).await.unwrap());

    let seen: Vec<_> = got
        .lock()
        .unwrap()
        .iter()
        .map(|body| {
            (
                body["first_this_week"].as_bool().unwrap(),
                body["first_this_month"].as_bool().unwrap(),
                body.get("apps_month_total").is_some(),
            )
        })
        .collect();
    assert_eq!(
        seen,
        [
            (true, true, true),
            (false, false, false),
            (true, false, false),
            (true, true, true),
            (false, false, false),
        ]
    );
    let last = usage::last_sent(&state.db).await.unwrap().unwrap();
    assert_eq!(last.to_string(), "2027-01-03");
}

#[tokio::test]
async fn a_failed_send_is_tried_again() {
    let (state, _dir) = quiet().await;
    let (url, got) = stand_in(StatusCode::INTERNAL_SERVER_ERROR).await;
    assert!(usage::tick(&state, &url, at("2026-12-14")).await.is_err());
    assert!(usage::tick(&state, &url, at("2026-12-14")).await.is_err());
    assert_eq!(got.lock().unwrap().len(), 2);
    assert_eq!(usage::last_sent(&state.db).await.unwrap(), None);
    // Nothing went through: still the first of the week and month.
    let body = usage::payload(&state, at("2026-12-14")).await.unwrap();
    assert_eq!(body["first_this_week"], true);
    assert_eq!(body["first_this_month"], true);
}

#[tokio::test]
async fn turned_off_it_sends_nothing() {
    let (state, _dir) = quiet().await;
    let (url, got) = stand_in(StatusCode::NO_CONTENT).await;
    usage::set_enabled(&state.db, false).await.unwrap();
    assert!(!usage::tick(&state, &url, at("2026-12-14")).await.unwrap());
    usage::set_enabled(&state.db, true).await.unwrap();
    // SAFETY: nextest runs each test in its own process; no other thread reads the environment now.
    unsafe { std::env::set_var("LITHIUM_USAGE", "off") };
    let sent = usage::tick(&state, &url, at("2026-12-14")).await.unwrap();
    unsafe { std::env::remove_var("LITHIUM_USAGE") };
    assert!(!sent);
    assert!(got.lock().unwrap().is_empty());
}

#[tokio::test]
async fn admins_see_and_switch_it_others_cannot() {
    let (app, _state, owner, _dir) = app().await;
    let (_, user) = create_user(&app, &owner, "sam", "user").await;

    let response = call(
        &app,
        Method::GET,
        "/api/v1/server/usage",
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let body = json(response).await;
    assert_eq!(body["enabled"], true);
    assert_eq!(body["last_sent"], Value::Null);
    assert_eq!(body["preview"]["first_this_month"], true);
    // The owner's session (used by this request) and sam's.
    assert_eq!(body["preview"]["apps_total"], 2);

    for (method, payload) in [
        (Method::GET, None),
        (Method::PUT, Some(json!({ "enabled": false }))),
    ] {
        let response = call(&app, method, "/api/v1/server/usage", Some(&user), payload).await;
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
    }

    let response = call(
        &app,
        Method::PUT,
        "/api/v1/server/usage",
        Some(&owner),
        Some(json!({ "enabled": false })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(json(response).await["enabled"], false);
}
