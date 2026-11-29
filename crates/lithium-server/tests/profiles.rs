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

fn png(width: u32, height: u32) -> Vec<u8> {
    let image =
        image::RgbImage::from_fn(width, height, |x, _| image::Rgb([(x % 256) as u8, 80, 160]));
    let mut bytes = Vec::new();
    image::DynamicImage::ImageRgb8(image)
        .write_to(
            &mut std::io::Cursor::new(&mut bytes),
            image::ImageFormat::Png,
        )
        .unwrap();
    bytes
}

async fn put_avatar(app: &Router, uri: &str, token: &str, body: Vec<u8>) -> StatusCode {
    let request = axum::http::Request::builder()
        .method(Method::PUT)
        .uri(uri)
        .header(axum::http::header::AUTHORIZATION, format!("Bearer {token}"))
        .header(axum::http::header::CONTENT_TYPE, "image/png")
        .body(axum::body::Body::from(body))
        .unwrap();
    tower::ServiceExt::oneshot(app.clone(), request)
        .await
        .unwrap()
        .status()
}

#[tokio::test]
async fn avatar_upload_crops_caches_and_deletes() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;

    assert_eq!(
        put_avatar(&app, "/api/v1/me/avatar", &owner, png(1200, 800)).await,
        StatusCode::NO_CONTENT
    );
    let me = json(call(&app, Method::GET, "/api/v1/me", Some(&owner), None).await).await;
    let url = me["avatar_url"].as_str().unwrap().to_owned();
    assert!(url.starts_with("/api/v1/users/1/avatar?v="), "{url}");

    let response = call(&app, Method::GET, &url, Some(&owner), None).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["content-type"], "image/jpeg");
    assert!(
        response.headers()["cache-control"]
            .to_str()
            .unwrap()
            .contains("immutable")
    );
    let etag = response.headers()["etag"].clone();
    let decoded = image::load_from_memory(&common::text_bytes(response).await).unwrap();
    assert_eq!((decoded.width(), decoded.height()), (512, 512));

    let request = axum::http::Request::builder()
        .uri(&url)
        .header(axum::http::header::AUTHORIZATION, format!("Bearer {owner}"))
        .header(axum::http::header::IF_NONE_MATCH, etag)
        .body(axum::body::Body::empty())
        .unwrap();
    let cached = tower::ServiceExt::oneshot(app.clone(), request)
        .await
        .unwrap();
    assert_eq!(cached.status(), StatusCode::NOT_MODIFIED);

    // A new photo gets a new URL; small photos are not upscaled.
    assert_eq!(
        put_avatar(&app, "/api/v1/me/avatar", &owner, png(100, 300)).await,
        StatusCode::NO_CONTENT
    );
    let me = json(call(&app, Method::GET, "/api/v1/me", Some(&owner), None).await).await;
    let second = me["avatar_url"].as_str().unwrap().to_owned();
    assert_ne!(second, url);
    let small = image::load_from_memory(
        &common::text_bytes(call(&app, Method::GET, &second, Some(&owner), None).await).await,
    )
    .unwrap();
    assert_eq!((small.width(), small.height()), (100, 100));

    let response = call(
        &app,
        Method::DELETE,
        "/api/v1/me/avatar",
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    let me = json(call(&app, Method::GET, "/api/v1/me", Some(&owner), None).await).await;
    assert!(me["avatar_url"].is_null());
    assert_eq!(
        call(&app, Method::GET, &second, Some(&owner), None)
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn bad_or_huge_avatars_are_rejected() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let uri = "/api/v1/me/avatar";
    assert_eq!(
        put_avatar(&app, uri, &owner, b"not an image".to_vec()).await,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        put_avatar(&app, uri, &owner, Vec::new()).await,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        put_avatar(&app, uri, &owner, png(8001, 2)).await,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        put_avatar(&app, uri, &owner, vec![0; 10 * 1024 * 1024 + 1]).await,
        StatusCode::PAYLOAD_TOO_LARGE
    );
}

#[tokio::test]
async fn avatar_permissions() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (kid_id, kid) = create_user(&app, &owner, "kid", "user").await;
    let (_, sam) = create_user(&app, &owner, "sam", "user").await;
    let (_, admin) = create_user(&app, &owner, "admin", "admin").await;

    // Users can't set others' photos; admins can, except the owner's.
    assert_eq!(
        put_avatar(
            &app,
            &format!("/api/v1/users/{kid_id}/avatar"),
            &sam,
            png(10, 10)
        )
        .await,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        put_avatar(
            &app,
            &format!("/api/v1/users/{kid_id}/avatar"),
            &admin,
            png(10, 10)
        )
        .await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        put_avatar(&app, "/api/v1/users/1/avatar", &admin, png(10, 10)).await,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        put_avatar(&app, "/api/v1/users/999/avatar", &owner, png(10, 10)).await,
        StatusCode::NOT_FOUND
    );

    let url =
        json(call(&app, Method::GET, "/api/v1/me", Some(&kid), None).await).await["avatar_url"]
            .as_str()
            .unwrap()
            .to_owned();
    assert_eq!(
        call(&app, Method::GET, &url, Some(&kid), None)
            .await
            .status(),
        StatusCode::OK
    );
    assert_eq!(
        call(&app, Method::GET, &url, Some(&owner), None)
            .await
            .status(),
        StatusCode::OK
    );
    // Another plain user only sees it once kid is on the profile switcher (has a PIN).
    assert_eq!(
        call(&app, Method::GET, &url, Some(&sam), None)
            .await
            .status(),
        StatusCode::NOT_FOUND
    );

    // Deleting the account deletes the photo.
    call(
        &app,
        Method::DELETE,
        &format!("/api/v1/users/{kid_id}"),
        Some(&owner),
        None,
    )
    .await;
    let (left,): (i64,) = sqlx::query_as("SELECT count(*) FROM user_avatars")
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(left, 0);
}
