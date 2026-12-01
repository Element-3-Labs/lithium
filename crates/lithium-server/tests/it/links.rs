use crate::common;

use axum::http::{Method, StatusCode};
use common::{call, json, me_status, setup_owner};
use lithium_server::build_router;
use serde_json::{Value, json};

fn server(token: &str) -> Value {
    json!({ "url": "http://192.168.1.20:8730", "name": "Home", "key": "k3y", "token": token })
}

#[tokio::test]
async fn devices_get_their_own_token_and_name() {
    let (state, _data) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;

    let response = call(
        &app,
        Method::POST,
        "/api/v1/me/devices",
        Some(&owner),
        Some(json!({ "name": "  " })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    let response = call(
        &app,
        Method::POST,
        "/api/v1/me/devices",
        Some(&owner),
        Some(json!({ "name": "Linked device" })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::CREATED);
    let tv = json(response).await["token"].as_str().unwrap().to_owned();
    assert_eq!(me_status(&app, &tv).await, StatusCode::OK);

    // The new device names itself, and shows up on its own in the device list.
    let response = call(
        &app,
        Method::PATCH,
        "/api/v1/me/device",
        Some(&tv),
        Some(json!({ "name": "Living room TV" })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    let devices =
        json(call(&app, Method::GET, "/api/v1/me/devices", Some(&owner), None).await).await;
    let names: Vec<&str> = devices
        .as_array()
        .unwrap()
        .iter()
        .map(|d| d["name"].as_str().unwrap())
        .collect();
    assert!(names.contains(&"Living room TV"), "{names:?}");

    // Signing it out leaves the first device signed in.
    let id = devices
        .as_array()
        .unwrap()
        .iter()
        .find(|d| d["name"] == "Living room TV")
        .unwrap()["id"]
        .as_i64()
        .unwrap();
    call(
        &app,
        Method::DELETE,
        &format!("/api/v1/me/devices/{id}"),
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(me_status(&app, &tv).await, StatusCode::UNAUTHORIZED);
    assert_eq!(me_status(&app, &owner).await, StatusCode::OK);
}

#[tokio::test]
async fn link_codes_hand_servers_over_once() {
    let (state, _data) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;

    // Only signed-in people leave servers, and only well-formed ones.
    let offer = json!({ "servers": [server("lit_a")] });
    assert_eq!(
        call(
            &app,
            Method::POST,
            "/api/v1/links",
            None,
            Some(offer.clone())
        )
        .await
        .status(),
        StatusCode::UNAUTHORIZED
    );
    for bad in [
        json!({ "servers": [] }),
        json!({ "servers": [{ "url": "ftp://x", "name": "a", "key": "b", "token": "c" }] }),
    ] {
        let response = call(&app, Method::POST, "/api/v1/links", Some(&owner), Some(bad)).await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    }

    let response = call(
        &app,
        Method::POST,
        "/api/v1/links",
        Some(&owner),
        Some(offer),
    )
    .await;
    assert_eq!(response.status(), StatusCode::CREATED);
    let code = json(response).await["code"].as_str().unwrap().to_owned();
    assert!(
        code.len() == 6 && code.chars().all(|c| c.is_ascii_digit()),
        "{code}"
    );

    // Anyone with the code gets the servers, once; spaces in the typed code don't matter.
    let typed = format!("{} {}", &code[..3], &code[3..]);
    let response = call(
        &app,
        Method::POST,
        "/api/v1/links/claim",
        None,
        Some(json!({ "code": typed })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let bundle = json(response).await;
    assert_eq!(bundle["servers"][0]["token"], "lit_a");
    assert_eq!(bundle["servers"][0]["url"], "http://192.168.1.20:8730");
    let again = call(
        &app,
        Method::POST,
        "/api/v1/links/claim",
        None,
        Some(json!({ "code": code })),
    )
    .await;
    assert_eq!(again.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn guessing_codes_is_throttled() {
    let (state, _data) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let response = call(
        &app,
        Method::POST,
        "/api/v1/links",
        Some(&owner),
        Some(json!({ "servers": [server("lit_b")] })),
    )
    .await;
    let code = json(response).await["code"].as_str().unwrap().to_owned();
    let wrong = if code == "000000" { "000001" } else { "000000" };

    let mut statuses = Vec::new();
    for _ in 0..12 {
        let response = call(
            &app,
            Method::POST,
            "/api/v1/links/claim",
            None,
            Some(json!({ "code": wrong })),
        )
        .await;
        statuses.push(response.status());
    }
    assert!(
        statuses.contains(&StatusCode::TOO_MANY_REQUESTS),
        "{statuses:?}"
    );
    // Once throttled, even the right code waits: guessing can't continue in the meantime.
    let response = call(
        &app,
        Method::POST,
        "/api/v1/links/claim",
        None,
        Some(json!({ "code": code })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::TOO_MANY_REQUESTS);
}
