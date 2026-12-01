use crate::common;

use axum::Router;
use axum::http::{Method, StatusCode, header};
use common::{PASSWORD, call, create_library, create_user, json, setup_owner};
use lithium_server::build_router;
use serde_json::{Value, json};

async fn invite(app: &Router, token: &str, body: Value) -> (StatusCode, Value) {
    let response = call(
        app,
        Method::POST,
        "/api/v1/invites",
        Some(token),
        Some(body),
    )
    .await;
    let status = response.status();
    (status, json(response).await)
}

async fn accept(app: &Router, code: &str, username: &str) -> axum::response::Response {
    let body = json!({ "username": username, "display_name": "Sam", "password": PASSWORD });
    call(
        app,
        Method::POST,
        &format!("/api/v1/join/{code}"),
        None,
        Some(body),
    )
    .await
}

#[tokio::test]
async fn household_member_joins_with_granted_libraries() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (movies, music) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let shared = create_library(&app, &owner, "movies", movies.path()).await;
    create_library(&app, &owner, "music", music.path()).await;

    let (status, created) = invite(
        &app,
        &owner,
        json!({ "library_ids": [shared["id"]], "note": "Sam" }),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let code = created["code"].as_str().unwrap().to_owned();
    assert!(code.starts_with("inv_"));
    assert_eq!(created["role"], "user");

    // Listed without its code; only the hash is stored.
    let list = json(call(&app, Method::GET, "/api/v1/invites", Some(&owner), None).await).await;
    assert_eq!(list.as_array().unwrap().len(), 1);
    assert_eq!(list[0]["note"], "Sam");
    assert_eq!(list[0]["library_ids"], json!([shared["id"]]));
    assert!(list[0].get("code").is_none());
    let stored: Vec<(String,)> = sqlx::query_as("SELECT code_hash FROM invites")
        .fetch_all(&state.db)
        .await
        .unwrap();
    assert_ne!(stored[0].0, code);

    // Anyone with the link sees what it offers.
    let info = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/join/{code}"),
            None,
            None,
        )
        .await,
    )
    .await;
    assert_eq!(info["invited_by"], "Owner");
    assert_eq!(info["library_count"], 1);
    assert_eq!(info["server_name"], state.identity.name.as_str());

    let response = accept(&app, &code, "sam").await;
    assert_eq!(response.status(), StatusCode::OK);
    assert!(
        response.headers()[header::SET_COOKIE]
            .to_str()
            .unwrap()
            .contains("HttpOnly")
    );
    let session = json(response).await;
    assert_eq!(session["user"]["role"], "user");
    let sam = session["token"].as_str().unwrap();
    let libraries = json(call(&app, Method::GET, "/api/v1/libraries", Some(sam), None).await).await;
    let ids: Vec<_> = libraries
        .as_array()
        .unwrap()
        .iter()
        .map(|l| l["id"].clone())
        .collect();
    assert_eq!(ids, vec![shared["id"].clone()]);
    common::login(&app, "sam", PASSWORD).await;

    // Single use: the link now says to sign in, and is no longer pending.
    assert_eq!(
        accept(&app, &code, "sam2").await.status(),
        StatusCode::CONFLICT
    );
    let info = call(
        &app,
        Method::GET,
        &format!("/api/v1/join/{code}"),
        None,
        None,
    )
    .await;
    assert_eq!(info.status(), StatusCode::CONFLICT);
    let list = json(call(&app, Method::GET, "/api/v1/invites", Some(&owner), None).await).await;
    assert!(list.as_array().unwrap().is_empty());
}

#[tokio::test]
async fn unknown_expired_and_revoked_codes_are_not_found() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;

    assert_eq!(
        accept(&app, "inv_nope", "sam").await.status(),
        StatusCode::NOT_FOUND
    );

    let (_, expired) = invite(&app, &owner, json!({})).await;
    sqlx::query("UPDATE invites SET expires_at = '2000-01-01T00:00:00Z' WHERE id = ?")
        .bind(expired["id"].as_i64())
        .execute(&state.db)
        .await
        .unwrap();
    let code = expired["code"].as_str().unwrap();
    assert_eq!(
        accept(&app, code, "sam").await.status(),
        StatusCode::NOT_FOUND
    );
    let info = call(
        &app,
        Method::GET,
        &format!("/api/v1/join/{code}"),
        None,
        None,
    )
    .await;
    assert_eq!(info.status(), StatusCode::NOT_FOUND);

    let (_, revoked) = invite(&app, &owner, json!({})).await;
    let uri = format!("/api/v1/invites/{}", revoked["id"]);
    let response = call(&app, Method::DELETE, &uri, Some(&owner), None).await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    let code = revoked["code"].as_str().unwrap();
    assert_eq!(
        accept(&app, code, "sam").await.status(),
        StatusCode::NOT_FOUND
    );
    let again = call(&app, Method::DELETE, &uri, Some(&owner), None).await;
    assert_eq!(again.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn taken_username_leaves_the_invite_usable() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (_, created) = invite(&app, &owner, json!({ "role": "admin" })).await;
    let code = created["code"].as_str().unwrap();

    assert_eq!(
        accept(&app, code, "OWNER").await.status(),
        StatusCode::CONFLICT
    );
    assert_eq!(
        accept(&app, code, "bad name").await.status(),
        StatusCode::BAD_REQUEST
    );
    let response = accept(&app, code, "sam").await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(json(response).await["user"]["role"], "admin");
}

#[tokio::test]
async fn only_admins_invite_and_input_is_checked() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (_, kid) = create_user(&app, &owner, "kid", "user").await;
    let (_, admin) = create_user(&app, &owner, "admin", "admin").await;

    assert_eq!(invite(&app, &kid, json!({})).await.0, StatusCode::FORBIDDEN);
    let list = call(&app, Method::GET, "/api/v1/invites", Some(&kid), None).await;
    assert_eq!(list.status(), StatusCode::FORBIDDEN);
    assert_eq!(invite(&app, &admin, json!({})).await.0, StatusCode::CREATED);

    for bad in [
        json!({ "role": "owner" }),
        json!({ "expires_in_days": 0 }),
        json!({ "expires_in_days": 31 }),
        json!({ "library_ids": [999] }),
        json!({ "note": "x".repeat(101) }),
    ] {
        assert_eq!(
            invite(&app, &owner, bad.clone()).await.0,
            StatusCode::BAD_REQUEST,
            "{bad}"
        );
    }
    // Rejected invites leave nothing behind.
    let list = json(call(&app, Method::GET, "/api/v1/invites", Some(&owner), None).await).await;
    assert_eq!(list.as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn repeated_failures_on_one_code_are_throttled() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (_, created) = invite(&app, &owner, json!({})).await;
    let code = created["code"].as_str().unwrap();
    for _ in 0..10 {
        assert_eq!(
            accept(&app, code, "owner").await.status(),
            StatusCode::CONFLICT
        );
    }
    assert_eq!(
        accept(&app, code, "sam").await.status(),
        StatusCode::TOO_MANY_REQUESTS
    );
}
