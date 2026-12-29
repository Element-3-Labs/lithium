//! The server's own logo in the full-screen player, for music without a cover.

use axum::Router;
use axum::http::{Method, StatusCode};
use lithium_server::build_router;
use serde_json::Value;

use crate::common::{self, call, json, setup_owner};

/// A PNG of `width` × `height`, transparent but for a red box.
fn logo(width: u32, height: u32, (x, y, w, h): (u32, u32, u32, u32)) -> Vec<u8> {
    let mut bytes = Vec::new();
    image::RgbaImage::from_fn(width, height, |px, py| {
        let inside = (x..x + w).contains(&px) && (y..y + h).contains(&py);
        image::Rgba([220, 20, 20, if inside { 255 } else { 0 }])
    })
    .write_to(
        &mut std::io::Cursor::new(&mut bytes),
        image::ImageFormat::Png,
    )
    .unwrap();
    bytes
}

async fn put(app: &Router, token: &str, body: Vec<u8>) -> axum::response::Response {
    let request = axum::http::Request::builder()
        .method(Method::PUT)
        .uri("/api/v1/player/logo")
        .header("authorization", format!("Bearer {token}"))
        .header("content-type", "image/png")
        .body(axum::body::Body::from(body))
        .unwrap();
    tower::ServiceExt::oneshot(app.clone(), request)
        .await
        .unwrap()
}

async fn get(app: &Router, token: &str) -> Value {
    json(call(app, Method::GET, "/api/v1/player/logo", Some(token), None).await).await
}

#[tokio::test]
async fn an_admin_sets_and_removes_the_logo_everyone_sees() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (_, lee) = common::create_user(&app, &owner, "lee", "user").await;
    assert!(get(&app, &lee).await.is_null());

    // Cut to what shows, its shape and its transparency kept.
    let set = put(&app, &owner, logo(400, 300, (100, 50, 200, 40))).await;
    assert_eq!(set.status(), StatusCode::OK);
    let seen = get(&app, &lee).await;
    assert_eq!((&seen["width"], &seen["height"]), (&200.into(), &40.into()));
    // The player takes its colours: red here.
    let accent = seen["colors"]["accent"].as_str().unwrap();
    assert!(
        accent.starts_with("#e") || accent.starts_with("#d"),
        "{accent}"
    );
    let url = seen["url"].as_str().unwrap().to_owned();
    let image = call(&app, Method::GET, &url, Some(&lee), None).await;
    assert_eq!(image.headers()["content-type"], "image/png");
    let decoded = image::load_from_memory(&common::text_bytes(image).await).unwrap();
    assert_eq!((decoded.width(), decoded.height()), (200, 40));

    // Another one: another address. Large ones are made smaller.
    let set = put(&app, &owner, logo(2000, 1000, (0, 0, 2000, 1000))).await;
    let seen = json(set).await;
    assert_eq!(
        (&seen["width"], &seen["height"]),
        (&512.into(), &256.into())
    );
    assert_ne!(seen["url"], url.as_str());

    let gone = call(
        &app,
        Method::DELETE,
        "/api/v1/player/logo",
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(gone.status(), StatusCode::NO_CONTENT);
    assert!(get(&app, &lee).await.is_null());
    let image = call(&app, Method::GET, &url, Some(&lee), None).await;
    assert_eq!(image.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn only_admins_change_it_and_only_a_picture_that_shows() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (_, lee) = common::create_user(&app, &owner, "lee", "user").await;
    let good = || logo(20, 20, (0, 0, 20, 20));

    assert_eq!(
        put(&app, &lee, good()).await.status(),
        StatusCode::FORBIDDEN
    );
    let delete = call(
        &app,
        Method::DELETE,
        "/api/v1/player/logo",
        Some(&lee),
        None,
    )
    .await;
    assert_eq!(delete.status(), StatusCode::FORBIDDEN);
    let anyone = call(&app, Method::GET, "/api/v1/player/logo", None, None).await;
    assert_eq!(anyone.status(), StatusCode::UNAUTHORIZED);
    for bad in [
        Vec::new(),
        b"<svg xmlns='http://www.w3.org/2000/svg'/>".to_vec(),
        logo(20, 20, (0, 0, 0, 0)),
    ] {
        assert_eq!(
            put(&app, &owner, bad).await.status(),
            StatusCode::BAD_REQUEST
        );
    }
    assert!(get(&app, &owner).await.is_null());
}
