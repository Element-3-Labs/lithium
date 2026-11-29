mod common;

use axum::Router;
use axum::http::{Method, StatusCode};
use common::{call, create_user, json, setup_owner};
use lithium_server::build_router;
use serde_json::{Value, json};

async fn patch_me(app: &Router, token: &str, body: Value) -> (StatusCode, Value) {
    let response = call(app, Method::PATCH, "/api/v1/me", Some(token), Some(body)).await;
    let status = response.status();
    (status, json(response).await)
}

#[tokio::test]
async fn profile_fields_are_saved_validated_and_cleared() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;

    let me = json(call(&app, Method::GET, "/api/v1/me", Some(&owner), None).await).await;
    assert_eq!(me["subtitle_mode"], "forced");
    assert!(me["email"].is_null() && me["avatar_url"].is_null());
    assert_eq!(me["has_pin"], false);

    let (status, me) = patch_me(
        &app,
        &owner,
        json!({ "email": " owner@example.com ", "audio_language": "FRE", "subtitle_mode": "always", "subtitle_language": "eng" }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(me["email"], "owner@example.com");
    assert_eq!(me["audio_language"], "fre");
    assert_eq!(me["subtitle_mode"], "always");
    assert_eq!(me["subtitle_language"], "eng");

    // Omitted fields are kept; empty strings clear.
    let (_, me) = patch_me(&app, &owner, json!({ "advanced": true })).await;
    assert_eq!(me["email"], "owner@example.com");
    let (_, me) = patch_me(&app, &owner, json!({ "email": "", "audio_language": "" })).await;
    assert!(me["email"].is_null() && me["audio_language"].is_null());
    assert_eq!(me["subtitle_language"], "eng");

    for bad in [
        json!({ "email": "not-an-email" }),
        json!({ "audio_language": "french" }),
        json!({ "subtitle_mode": "sometimes" }),
    ] {
        let status = patch_me(&app, &owner, bad.clone()).await.0;
        assert!(
            status == StatusCode::BAD_REQUEST || status == StatusCode::UNPROCESSABLE_ENTITY,
            "{bad}: {status}"
        );
    }
}

#[tokio::test]
async fn emails_are_unique_ignoring_case_and_admins_can_set_them() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (kid_id, kid) = create_user(&app, &owner, "kid", "user").await;

    assert_eq!(
        patch_me(&app, &owner, json!({ "email": "Home@Example.com" }))
            .await
            .0,
        StatusCode::OK
    );
    assert_eq!(
        patch_me(&app, &kid, json!({ "email": "home@example.COM" }))
            .await
            .0,
        StatusCode::CONFLICT
    );

    let uri = format!("/api/v1/users/{kid_id}");
    let response = call(
        &app,
        Method::PATCH,
        &uri,
        Some(&owner),
        Some(json!({ "email": "kid@example.com" })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(json(response).await["email"], "kid@example.com");
}
