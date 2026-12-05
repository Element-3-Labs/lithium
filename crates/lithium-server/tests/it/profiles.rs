use crate::common;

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
        json!({ "email": " owner@example.com ", "audio_language": "FRE", "subtitle_mode": "always", "subtitle_language": "eng", "spoken_language": "fr-FR", "content_language": "de-DE" }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(me["email"], "owner@example.com");
    assert_eq!(me["audio_language"], "fre");
    assert_eq!(me["subtitle_mode"], "always");
    assert_eq!(me["subtitle_language"], "eng");
    assert_eq!(me["spoken_language"], "fr-FR");
    assert_eq!(me["content_language"], "de-DE");

    // Omitted fields are kept; empty strings clear.
    let (_, me) = patch_me(&app, &owner, json!({ "advanced": true })).await;
    assert_eq!(me["email"], "owner@example.com");
    let (_, me) = patch_me(
        &app,
        &owner,
        json!({ "email": "", "audio_language": "", "spoken_language": "" }),
    )
    .await;
    assert!(
        me["email"].is_null() && me["audio_language"].is_null() && me["spoken_language"].is_null()
    );
    assert_eq!(me["content_language"], "de-DE");
    assert_eq!(me["subtitle_language"], "eng");

    for bad in [
        json!({ "email": "not-an-email" }),
        json!({ "audio_language": "french" }),
        json!({ "spoken_language": "fr_FR" }),
        json!({ "content_language": "french" }),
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
    let response_etag = etag.clone();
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

    // Resized for a small slot, as WebP when the client takes it.
    let small =
        common::get_accepting(&app, &format!("{url}&width=40"), &owner, "image/webp,*/*").await;
    assert_eq!(small.headers()["vary"], "Accept");
    let expected = if common::ffmpeg_has_webp() {
        "image/webp"
    } else {
        "image/jpeg"
    };
    assert_eq!(small.headers()["content-type"], expected);
    assert_ne!(small.headers()["etag"], response_etag);
    let decoded = image::load_from_memory(&common::text_bytes(small).await).unwrap();
    assert_eq!((decoded.width(), decoded.height()), (48, 48));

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

async fn set_pin(app: &Router, token: &str, pin: &str, password: &str) -> StatusCode {
    let body = json!({ "pin": pin, "password": password });
    call(app, Method::PUT, "/api/v1/me/pin", Some(token), Some(body))
        .await
        .status()
}

async fn switch(
    app: &Router,
    token: &str,
    user_id: i64,
    pin: Option<&str>,
) -> axum::response::Response {
    let body = json!({ "user_id": user_id, "pin": pin });
    call(
        app,
        Method::POST,
        "/api/v1/auth/switch",
        Some(token),
        Some(body),
    )
    .await
}

#[tokio::test]
async fn pin_needs_the_password_and_is_validated() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;

    assert_eq!(
        set_pin(&app, &owner, "1234", "wrong password").await,
        StatusCode::FORBIDDEN
    );
    for bad in ["123", "123456789", "12a4"] {
        assert_eq!(
            set_pin(&app, &owner, bad, common::PASSWORD).await,
            StatusCode::BAD_REQUEST,
            "{bad}"
        );
    }
    assert_eq!(
        set_pin(&app, &owner, "1234", common::PASSWORD).await,
        StatusCode::NO_CONTENT
    );
    let me = json(call(&app, Method::GET, "/api/v1/me", Some(&owner), None).await).await;
    assert_eq!(me["has_pin"], true);

    let remove = |password: &str| json!({ "password": password });
    let response = call(
        &app,
        Method::DELETE,
        "/api/v1/me/pin",
        Some(&owner),
        Some(remove("nope")),
    )
    .await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    let response = call(
        &app,
        Method::DELETE,
        "/api/v1/me/pin",
        Some(&owner),
        Some(remove(common::PASSWORD)),
    )
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    let me = json(call(&app, Method::GET, "/api/v1/me", Some(&owner), None).await).await;
    assert_eq!(me["has_pin"], false);
}

#[tokio::test]
async fn switching_profiles_on_a_shared_device() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (sam_id, sam) = create_user(&app, &owner, "sam", "user").await;
    let (kid_id, _) = create_user(&app, &owner, "kid", "user").await;

    // Nobody has a PIN: nothing to switch to, and switching is refused.
    let profiles =
        json(call(&app, Method::GET, "/api/v1/profiles", Some(&owner), None).await).await;
    assert!(profiles.as_array().unwrap().is_empty());
    assert_eq!(
        switch(&app, &owner, sam_id, None).await.status(),
        StatusCode::UNAUTHORIZED
    );

    assert_eq!(
        set_pin(&app, &sam, "4321", common::PASSWORD).await,
        StatusCode::NO_CONTENT
    );
    // Admins can give a PIN too (e.g. for a kid).
    let response = call(
        &app,
        Method::PATCH,
        &format!("/api/v1/users/{kid_id}"),
        Some(&owner),
        Some(json!({ "pin": "9999" })),
    )
    .await;
    assert_eq!(json(response).await["has_pin"], true);

    let profiles =
        json(call(&app, Method::GET, "/api/v1/profiles", Some(&owner), None).await).await;
    let names: Vec<_> = profiles
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["display_name"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["kid", "sam"]);
    assert!(profiles[0].get("email").is_none());

    assert_eq!(
        switch(&app, &owner, sam_id, Some("0000")).await.status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        common::me_status(&app, &owner).await,
        StatusCode::OK,
        "a wrong PIN keeps the device signed in"
    );

    let response = switch(&app, &owner, sam_id, Some("4321")).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert!(response.headers().contains_key("set-cookie"));
    let session = json(response).await;
    assert_eq!(session["user"]["username"], "sam");
    let tv = session["token"].as_str().unwrap().to_owned();
    assert_eq!(
        common::me_status(&app, &owner).await,
        StatusCode::UNAUTHORIZED,
        "the previous session is gone"
    );
    assert_eq!(common::me_status(&app, &tv).await, StatusCode::OK);

    // The owner has no PIN, so the kid on the TV can't switch to them.
    assert_eq!(
        switch(&app, &tv, 1, None).await.status(),
        StatusCode::UNAUTHORIZED
    );
}

#[tokio::test]
async fn wrong_pins_are_throttled() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (sam_id, sam) = create_user(&app, &owner, "sam", "user").await;
    set_pin(&app, &sam, "4321", common::PASSWORD).await;
    for _ in 0..10 {
        assert_eq!(
            switch(&app, &owner, sam_id, Some("1111")).await.status(),
            StatusCode::UNAUTHORIZED
        );
    }
    assert_eq!(
        switch(&app, &owner, sam_id, Some("4321")).await.status(),
        StatusCode::TOO_MANY_REQUESTS
    );
}
