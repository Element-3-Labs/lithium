use crate::common;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::Router;
use axum::http::{Method, StatusCode};
use common::{call, create_user, get, json, setup_owner};
use lithium_server::public_name::TxtLookup;
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};

/// Answers TXT lookups from a map; names in `down` fail as if DNS were unreachable.
#[derive(Default, Clone)]
struct StubDns {
    records: Arc<Mutex<HashMap<String, Vec<String>>>>,
}

impl StubDns {
    fn set(&self, name: &str, values: &[&str]) {
        self.records
            .lock()
            .unwrap()
            .insert(name.into(), values.iter().map(|v| v.to_string()).collect());
    }
}

impl TxtLookup for StubDns {
    fn txt<'a>(
        &'a self,
        name: &'a str,
    ) -> std::pin::Pin<Box<dyn Future<Output = anyhow::Result<Vec<String>>> + Send + 'a>> {
        Box::pin(async move {
            if name.ends_with("down.example") {
                anyhow::bail!("timed out");
            }
            Ok(self
                .records
                .lock()
                .unwrap()
                .get(name)
                .cloned()
                .unwrap_or_default())
        })
    }
}

async fn app_with_dns() -> (Router, AppState, StubDns, tempfile::TempDir) {
    let (mut state, dir) = common::state().await;
    let dns = StubDns::default();
    state.dns = Arc::new(dns.clone());
    (build_router(state.clone(), None), state, dns, dir)
}

async fn put(app: &Router, token: &str, body: Value) -> (StatusCode, Value) {
    let response = call(
        app,
        Method::PUT,
        "/api/v1/settings/server",
        Some(token),
        Some(body),
    )
    .await;
    let status = response.status();
    (status, json(response).await)
}

#[tokio::test]
async fn public_name_is_verified_through_dns() {
    let (app, state, dns, _dir) = app_with_dns().await;
    let owner = setup_owner(&app).await;
    let key = state.identity.public_key.clone();

    let settings = json(
        call(
            &app,
            Method::GET,
            "/api/v1/settings/server",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(settings["public_name_status"], "unset");
    assert_eq!(settings["public_key"], key.as_str());
    assert_eq!(settings["dns_record_value"], format!("lithium=1 key={key}"));
    assert!(settings["dns_record_name"].is_null());

    // Not published yet: the response says exactly what to add.
    let (status, settings) = put(&app, &owner, json!({ "public_name": "Den.Example.com" })).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(settings["public_name"], "den.example.com");
    assert_eq!(settings["public_name_status"], "missing");
    assert_eq!(settings["dns_record_name"], "_lithium.den.example.com");
    assert!(settings["public_name_checked_at"].is_string());

    dns.set(
        "_lithium.den.example.com",
        &["v=other", "lithium=1 key=someoneelse"],
    );
    let verify = |app: Router, owner: String| async move {
        json(
            call(
                &app,
                Method::POST,
                "/api/v1/settings/server/verify",
                Some(&owner),
                None,
            )
            .await,
        )
        .await
    };
    assert_eq!(
        verify(app.clone(), owner.clone()).await["public_name_status"],
        "mismatch"
    );

    dns.set(
        "_lithium.den.example.com",
        &[&format!("lithium=1 key={key}")],
    );
    assert_eq!(
        verify(app.clone(), owner.clone()).await["public_name_status"],
        "verified"
    );

    let (_, settings) = put(&app, &owner, json!({ "public_name": "den.down.example" })).await;
    assert_eq!(settings["public_name_status"], "unreachable");

    let (_, settings) = put(&app, &owner, json!({ "public_name": "" })).await;
    assert_eq!(settings["public_name_status"], "unset");
    assert!(settings["public_name"].is_null());
}

#[tokio::test]
async fn resolve_returns_the_published_key() {
    let (app, _state, dns, _dir) = app_with_dns().await;
    dns.set("_lithium.adam.example.org", &["lithium=1 key=adamskey"]);

    let response = get(&app, "/api/v1/resolve?name=Adam.example.org").await;
    assert_eq!(response.status(), StatusCode::OK);
    let body = json(response).await;
    assert_eq!(body["public_key"], "adamskey");
    assert_eq!(body["name"], "adam.example.org");

    for (uri, status) in [
        (
            "/api/v1/resolve?name=nobody.example.org",
            StatusCode::NOT_FOUND,
        ),
        ("/api/v1/resolve?name=x.down.example", StatusCode::NOT_FOUND),
        ("/api/v1/resolve?name=localhost", StatusCode::BAD_REQUEST),
    ] {
        assert_eq!(get(&app, uri).await.status(), status, "{uri}");
    }
}

#[tokio::test]
async fn rename_shows_in_health_and_only_admins_change_settings() {
    let (app, _state, _dns, _dir) = app_with_dns().await;
    let owner = setup_owner(&app).await;
    let (_, kid) = create_user(&app, &owner, "kid", "user").await;

    let (status, settings) = put(&app, &owner, json!({ "name": "  Den  " })).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(settings["name"], "Den");
    assert_eq!(
        json(get(&app, "/api/v1/health").await).await["server_name"],
        "Den"
    );

    for body in [
        json!({ "name": "" }),
        json!({ "public_name": "not a domain" }),
    ] {
        assert_eq!(put(&app, &owner, body).await.0, StatusCode::BAD_REQUEST);
    }
    assert_eq!(
        put(&app, &kid, json!({ "name": "Mine" })).await.0,
        StatusCode::FORBIDDEN
    );
    let response = call(
        &app,
        Method::GET,
        "/api/v1/settings/server",
        Some(&kid),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn the_unavailable_message_reaches_everyone_on_me() {
    let (app, _state, _dns, _dir) = app_with_dns().await;
    let owner = setup_owner(&app).await;
    let (_, user) = create_user(&app, &owner, "sam", "user").await;

    let (status, body) = put(
        &app,
        &owner,
        json!({ "unavailable_message": "  The NAS sleeps from 1 to 7 am. " }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body["unavailable_message"],
        "The NAS sleeps from 1 to 7 am."
    );
    let me = json(call(&app, Method::GET, "/api/v1/me", Some(&user), None).await).await;
    assert_eq!(me["unavailable_message"], "The NAS sleeps from 1 to 7 am.");
    assert_eq!(me["username"], "sam");

    let (status, _) = put(
        &app,
        &owner,
        json!({ "unavailable_message": "a".repeat(281) }),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) = put(&app, &user, json!({ "unavailable_message": "mine" })).await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    put(&app, &owner, json!({ "unavailable_message": "" })).await;
    let me = json(call(&app, Method::GET, "/api/v1/me", Some(&user), None).await).await;
    assert!(me["unavailable_message"].is_null(), "{me}");
}
