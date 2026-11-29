mod common;

use axum::http::{Method, StatusCode};
use common::{PASSWORD, call, create_user, json, login, me_status, setup_owner};
use lithium_server::build_router;
use serde_json::json;

async fn owner_id(app: &axum::Router, token: &str) -> i64 {
    json(call(app, Method::GET, "/api/v1/me", Some(token), None).await).await["id"]
        .as_i64()
        .unwrap()
}

#[tokio::test]
async fn regular_users_cannot_manage_accounts() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (_, kid) = create_user(&app, &owner, "kid", "user").await;

    let response = call(&app, Method::GET, "/api/v1/users", Some(&kid), None).await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    let body = json!({ "username": "x", "display_name": "x", "password": PASSWORD });
    let response = call(&app, Method::POST, "/api/v1/users", Some(&kid), Some(body)).await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn admin_lists_accounts_without_secrets() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (_, admin) = create_user(&app, &owner, "admin", "admin").await;

    let response = call(&app, Method::GET, "/api/v1/users", Some(&admin), None).await;
    assert_eq!(response.status(), StatusCode::OK);
    let body = common::text(response).await;
    assert!(!body.contains("argon2") && !body.contains("password") && !body.contains("token"));
    let users: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(users.as_array().unwrap().len(), 2);
}

#[tokio::test]
async fn create_rules() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    create_user(&app, &owner, "Alice", "user").await;

    let dup = json!({ "username": "alice", "display_name": "A", "password": PASSWORD });
    let response = call(&app, Method::POST, "/api/v1/users", Some(&owner), Some(dup)).await;
    assert_eq!(response.status(), StatusCode::CONFLICT);

    let second_owner =
        json!({ "username": "o2", "display_name": "O", "password": PASSWORD, "role": "owner" });
    let response = call(
        &app,
        Method::POST,
        "/api/v1/users",
        Some(&owner),
        Some(second_owner),
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);

    let default_role = json!({ "username": "bob", "display_name": "Bob", "password": PASSWORD });
    let response = call(
        &app,
        Method::POST,
        "/api/v1/users",
        Some(&owner),
        Some(default_role),
    )
    .await;
    assert_eq!(json(response).await["role"], "user");
}

#[tokio::test]
async fn get_unknown_user_is_404() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let response = call(&app, Method::GET, "/api/v1/users/999", Some(&owner), None).await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn owner_is_protected_from_admins() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let owner_id = owner_id(&app, &owner).await;
    let (_, admin) = create_user(&app, &owner, "admin", "admin").await;
    let uri = format!("/api/v1/users/{owner_id}");

    let rename = json!({ "display_name": "Pwned" });
    let response = call(&app, Method::PATCH, &uri, Some(&admin), Some(rename)).await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);

    let response = call(&app, Method::DELETE, &uri, Some(&admin), None).await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    let response = call(&app, Method::DELETE, &uri, Some(&owner), None).await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);

    let demote = json!({ "role": "user" });
    let response = call(&app, Method::PATCH, &uri, Some(&owner), Some(demote)).await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    assert_eq!(me_status(&app, &owner).await, StatusCode::OK);
}

#[tokio::test]
async fn update_changes_fields_and_password_reset_signs_out() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (kid_id, kid) = create_user(&app, &owner, "kid", "user").await;
    let uri = format!("/api/v1/users/{kid_id}");

    let promote = json!({ "display_name": "Kiddo", "role": "admin" });
    let user = json(call(&app, Method::PATCH, &uri, Some(&owner), Some(promote)).await).await;
    assert_eq!(user["display_name"], "Kiddo");
    assert_eq!(user["role"], "admin");
    assert_eq!(me_status(&app, &kid).await, StatusCode::OK);

    let reset = json!({ "password": "reset password" });
    let response = call(&app, Method::PATCH, &uri, Some(&owner), Some(reset)).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(me_status(&app, &kid).await, StatusCode::UNAUTHORIZED);
    login(&app, "kid", "reset password").await;

    let make_owner = json!({ "role": "owner" });
    let response = call(&app, Method::PATCH, &uri, Some(&owner), Some(make_owner)).await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn delete_signs_out_and_self_delete_is_refused() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (kid_id, kid) = create_user(&app, &owner, "kid", "user").await;
    let (admin_id, admin) = create_user(&app, &owner, "admin", "admin").await;

    let response = call(
        &app,
        Method::DELETE,
        &format!("/api/v1/users/{admin_id}"),
        Some(&admin),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);

    let response = call(
        &app,
        Method::DELETE,
        &format!("/api/v1/users/{kid_id}"),
        Some(&admin),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    assert_eq!(me_status(&app, &kid).await, StatusCode::UNAUTHORIZED);
    let response = call(
        &app,
        Method::GET,
        &format!("/api/v1/users/{kid_id}"),
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
}
