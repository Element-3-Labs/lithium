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
    // Another plain user doesn't see it: they aren't family.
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

async fn send(
    app: &Router,
    method: Method,
    uri: &str,
    token: &str,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let response = call(app, method, uri, Some(token), body).await;
    let status = response.status();
    let text = common::text(response).await;
    (status, serde_json::from_str(&text).unwrap_or(Value::Null))
}

const SAM: &str = "5a5a5a5a-0000-4000-8000-000000000001";
const ZOE: &str = "5a5a5a5a-0000-4000-8000-000000000002";

/// Puts profile `uid` (as `holder`, with the test password unless `password` says otherwise).
async fn put_profile(app: &Router, holder: &str, uid: &str, body: Value) -> (StatusCode, Value) {
    let mut body = body;
    if body.get("password").is_none() {
        body["password"] = json!(common::PASSWORD);
    }
    if body.get("library_ids").is_none() {
        body["library_ids"] = json!([]);
    }
    send(
        app,
        Method::PUT,
        &format!("/api/v1/me/profiles/{uid}"),
        holder,
        Some(body),
    )
    .await
}

async fn open(app: &Router, token: &str, uid: &str, pin: Option<&str>) -> (StatusCode, Value) {
    send(
        app,
        Method::POST,
        &format!("/api/v1/me/profiles/{uid}/session"),
        token,
        Some(json!({ "pin": pin })),
    )
    .await
}

async fn set_pin(app: &Router, token: &str, pin: &str, password: &str) -> StatusCode {
    let body = json!({ "pin": pin, "password": password });
    call(app, Method::PUT, "/api/v1/me/pin", Some(token), Some(body))
        .await
        .status()
}

async fn library(app: &Router, owner: &str, dir: &std::path::Path, kind: &str) -> i64 {
    let folder = dir.join(kind);
    std::fs::create_dir_all(&folder).unwrap();
    common::create_library(app, owner, kind, &folder).await["id"]
        .as_i64()
        .unwrap()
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
    let (status, _) = send(
        &app,
        Method::DELETE,
        "/api/v1/me/pin",
        &owner,
        Some(remove("nope")),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _) = send(
        &app,
        Method::DELETE,
        "/api/v1/me/pin",
        &owner,
        Some(remove(common::PASSWORD)),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let me = json(call(&app, Method::GET, "/api/v1/me", Some(&owner), None).await).await;
    assert_eq!(me["has_pin"], false);
}

#[tokio::test]
async fn a_profile_never_gets_more_than_its_holder() {
    let (state, dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let movies = library(&app, &owner, dir.path(), "movies").await;
    let shows = library(&app, &owner, dir.path(), "shows").await;
    let (olivier_id, olivier) = create_user(&app, &owner, "olivier", "user").await;
    let users = format!("/api/v1/users/{olivier_id}");
    send(
        &app,
        Method::PUT,
        &format!("{users}/libraries"),
        &owner,
        Some(json!({ "library_ids": [movies] })),
    )
    .await;
    send(
        &app,
        Method::PATCH,
        &users,
        &owner,
        Some(json!({ "max_age": 16 })),
    )
    .await;

    // The holder's password, and only the holder's libraries.
    let (status, _) = put_profile(
        &app,
        &olivier,
        SAM,
        json!({ "display_name": "Sam", "password": "wrong" }),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _) = put_profile(
        &app,
        &olivier,
        SAM,
        json!({ "display_name": "Sam", "library_ids": [shows] }),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, sam) = put_profile(
        &app,
        &olivier,
        SAM,
        json!({ "display_name": "Sam", "library_ids": [movies], "max_age": null, "pin": "1234" }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{sam}");
    assert_eq!(sam["max_age"], 16, "capped at the holder's");
    assert_eq!(sam["library_ids"], json!([movies]));
    assert_eq!(sam["has_pin"], true);
    assert_eq!(sam["holder"], false);
    assert_eq!(sam["uid"], SAM);
    let sam_id = sam["id"].as_i64().unwrap();

    let (_, family) = send(&app, Method::GET, "/api/v1/me/profiles", &olivier, None).await;
    let names: Vec<_> = family
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["display_name"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["olivier", "Sam"]);

    // Admins see the profile under its holder, and don't change it on its own.
    let (_, list) = send(&app, Method::GET, "/api/v1/users", &owner, None).await;
    let listed = list
        .as_array()
        .unwrap()
        .iter()
        .find(|u| u["id"] == sam_id)
        .unwrap();
    assert_eq!(listed["profile_of"], olivier_id);
    let sam_uri = format!("/api/v1/users/{sam_id}");
    for (method, uri, body) in [
        (
            Method::PATCH,
            sam_uri.clone(),
            Some(json!({ "max_age": 18 })),
        ),
        (
            Method::PUT,
            format!("{sam_uri}/libraries"),
            Some(json!({ "library_ids": [shows] })),
        ),
        (Method::DELETE, sam_uri.clone(), None),
    ] {
        let (status, _) = send(&app, method, &uri, &owner, body).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{uri}");
    }

    // A change to the holder caps their profiles.
    send(
        &app,
        Method::PATCH,
        &users,
        &owner,
        Some(json!({ "max_age": 12, "requests": "none" })),
    )
    .await;
    send(
        &app,
        Method::PUT,
        &format!("{users}/libraries"),
        &owner,
        Some(json!({ "library_ids": [shows] })),
    )
    .await;
    let (_, family) = send(&app, Method::GET, "/api/v1/me/profiles", &olivier, None).await;
    assert_eq!(family[1]["max_age"], 12);
    assert_eq!(family[1]["library_ids"], json!([]));
    assert_eq!(family[1]["requests"], false);

    // Deleting the holder deletes the profile.
    let (status, _) = send(&app, Method::DELETE, &users, &owner, None).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (status, _) = send(&app, Method::GET, &sam_uri, &owner, None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn the_family_opens_each_other_with_their_pins() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (_, stranger) = create_user(&app, &owner, "stranger", "user").await;
    put_profile(
        &app,
        &owner,
        SAM,
        json!({ "display_name": "Sam", "pin": "4321" }),
    )
    .await;
    put_profile(&app, &owner, ZOE, json!({ "display_name": "Zoé" })).await;

    // Only the family opens a profile.
    let (status, _) = open(&app, &stranger, SAM, Some("4321")).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = open(&app, &owner, SAM, Some("0000")).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(
        common::me_status(&app, &owner).await,
        StatusCode::OK,
        "a wrong PIN keeps the device signed in"
    );

    let (status, session) = open(&app, &owner, SAM, Some("4321")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(session["user"]["display_name"], "Sam");
    assert_eq!(session["user"]["profile_of"], 1);
    let sam = session["token"].as_str().unwrap().to_owned();
    assert_eq!(
        common::me_status(&app, &owner).await,
        StatusCode::UNAUTHORIZED,
        "the holder's session is replaced"
    );

    // A profile signs in nowhere on its own, and manages nothing.
    let (_, family) = send(&app, Method::GET, "/api/v1/me/profiles", &sam, None).await;
    assert_eq!(family.as_array().unwrap().len(), 3);
    for (method, uri, body) in [
        (
            Method::PUT,
            format!("/api/v1/me/profiles/{ZOE}"),
            json!({ "display_name": "Z", "library_ids": [], "password": "x" }),
        ),
        (
            Method::POST,
            "/api/v1/me/tokens".into(),
            json!({ "name": "t", "scope": "read" }),
        ),
        (
            Method::POST,
            "/api/v1/me/devices".into(),
            json!({ "name": "TV" }),
        ),
        (
            Method::PUT,
            "/api/v1/me/pin".into(),
            json!({ "pin": "1111", "password": "x" }),
        ),
    ] {
        let (status, _) = send(&app, method, &uri, &sam, Some(body)).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{uri}");
    }

    // Sam goes to Zoé (no PIN), and Zoé back to the holder (no PIN yet).
    let (status, session) = open(&app, &sam, ZOE, None).await;
    assert_eq!(status, StatusCode::OK);
    let zoe = session["token"].as_str().unwrap().to_owned();
    let (status, session) = open(&app, &zoe, "unknown-uid", None).await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{session}");
    let me = json(call(&app, Method::GET, "/api/v1/me", Some(&zoe), None).await).await;
    let owner_uid = family[0]["uid"].as_str().unwrap().to_owned();
    let (status, session) = open(&app, &zoe, &owner_uid, None).await;
    assert_eq!(status, StatusCode::OK, "{me}");
    let owner = session["token"].as_str().unwrap().to_owned();

    // With a PIN, the holder is guarded too.
    assert_eq!(
        set_pin(&app, &owner, "2468", common::PASSWORD).await,
        StatusCode::NO_CONTENT
    );
    let (_, session) = open(&app, &owner, ZOE, None).await;
    let zoe = session["token"].as_str().unwrap().to_owned();
    let (status, _) = open(&app, &zoe, &owner_uid, None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    for _ in 0..9 {
        open(&app, &zoe, &owner_uid, Some("1111")).await;
    }
    let (status, _) = open(&app, &zoe, &owner_uid, Some("2468")).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS);

    // Removing a profile needs the password.
    let (status, _) = send(
        &app,
        Method::DELETE,
        &format!("/api/v1/me/profiles/{SAM}"),
        &stranger,
        Some(json!({ "password": common::PASSWORD })),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "not the stranger's");
}

/// The holder's entries on `app`, as `GET /me/sync` gives them.
async fn entries(app: &Router, token: &str) -> Value {
    send(app, Method::GET, "/api/v1/me/sync", token, None)
        .await
        .1["entries"]
        .clone()
}

async fn push(app: &Router, token: &str, entries: Value) -> i64 {
    let (status, body) = send(
        app,
        Method::PUT,
        "/api/v1/me/sync",
        token,
        Some(json!({ "entries": entries })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    body["kept"].as_i64().unwrap()
}

#[tokio::test]
async fn profiles_follow_their_holder_to_other_servers() {
    let (a_state, a_dir) = common::state().await;
    let a = build_router(a_state, None);
    let (b_state, _b_dir) = common::state().await;
    let b = build_router(b_state, None);
    let on_a = setup_owner(&a).await;
    let on_b = setup_owner(&b).await;
    let movies = library(&a, &on_a, a_dir.path(), "movies").await;
    put_profile(
        &a,
        &on_a,
        SAM,
        json!({ "display_name": "Sam", "max_age": 10, "pin": "4321", "library_ids": [movies] }),
    )
    .await;
    set_pin(&a, &on_a, "2468", common::PASSWORD).await;
    // B already has Zoé under another uid: A's Zoé becomes that one.
    let (_, zoe_b) =
        put_profile(&b, &on_b, "0b0b0b0b-0000", json!({ "display_name": "Zoé" })).await;
    put_profile(&a, &on_a, ZOE, json!({ "display_name": "zoe" })).await;

    assert!(push(&b, &on_b, entries(&a, &on_a).await).await >= 3);
    let (_, family) = send(&b, Method::GET, "/api/v1/me/profiles", &on_b, None).await;
    assert_eq!(family[0]["has_pin"], true, "the holder's PIN came along");
    let sam = family
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["uid"] == SAM)
        .unwrap();
    assert_eq!(sam["max_age"], 10);
    assert_eq!(sam["has_pin"], true);
    assert_eq!(
        sam["library_ids"],
        json!([]),
        "libraries are chosen per server"
    );
    let zoe = family
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["uid"] == ZOE)
        .unwrap();
    assert_eq!(zoe["id"], zoe_b["id"], "the same Zoé, keeping her history");
    assert_eq!(family.as_array().unwrap().len(), 3);
    let (status, _) = open(&b, &on_b, SAM, Some("4321")).await;
    assert_eq!(status, StatusCode::OK, "Sam's PIN works on B");

    // B's old uid for Zoé goes away on A too; removing Sam on A removes him on B.
    let on_b = common::login(&b, "owner", common::PASSWORD).await;
    let (status, _) = send(
        &a,
        Method::DELETE,
        &format!("/api/v1/me/profiles/{SAM}"),
        &on_a,
        Some(json!({ "password": common::PASSWORD })),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    push(&b, &on_b, entries(&a, &on_a).await).await;
    push(&a, &on_a, entries(&b, &on_b).await).await;
    let (_, family) = send(&b, Method::GET, "/api/v1/me/profiles", &on_b, None).await;
    assert_eq!(family.as_array().unwrap().len(), 2);
    let (_, family) = send(&a, Method::GET, "/api/v1/me/profiles", &on_a, None).await;
    let uids: Vec<_> = family
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["uid"].clone())
        .collect();
    assert_eq!(uids.len(), 2);
    assert!(uids.contains(&json!(ZOE)));

    // A profile's session can't bring profiles or PINs.
    let (_, session) = open(&a, &on_a, ZOE, None).await;
    let zoe = session["token"].as_str().unwrap().to_owned();
    let entry = json!([{ "key": "profile:7a7a7a7a-1", "value": { "name": "Evil", "max_age": null, "requests": true, "pin_hash": null }, "changed_at": 1 },
                       { "key": "setting:pin", "value": null, "changed_at": 1 }]);
    assert_eq!(push(&a, &zoe, entry).await, 0);
}
