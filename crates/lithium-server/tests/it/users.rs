use crate::common;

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

#[tokio::test]
async fn people_delete_their_own_account_with_their_password() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (kid_id, kid) = create_user(&app, &owner, "kid", "user").await;
    sqlx::query(
        "INSERT INTO users (kind, username, display_name, password_hash, role, profile_of, created_at)
         VALUES ('local', 'kid-junior', 'Junior', '-', 'user', ?, '2026-01-01T00:00:00Z')",
    )
    .bind(kid_id)
    .execute(&state.db)
    .await
    .unwrap();

    let delete = async |token: &str, password: &str| {
        let body = Some(json!({ "password": password }));
        call(&app, Method::DELETE, "/api/v1/me", Some(token), body)
            .await
            .status()
    };
    assert_eq!(delete(&kid, "not my password").await, StatusCode::FORBIDDEN);
    assert_eq!(me_status(&app, &kid).await, StatusCode::OK);
    assert_eq!(delete(&owner, PASSWORD).await, StatusCode::BAD_REQUEST);
    let (_, remote) = remote_user(&state, "adam").await;
    assert_eq!(delete(&remote, PASSWORD).await, StatusCode::FORBIDDEN);

    assert_eq!(delete(&kid, PASSWORD).await, StatusCode::NO_CONTENT);
    assert_eq!(me_status(&app, &kid).await, StatusCode::UNAUTHORIZED);
    let left: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM users WHERE id = ?1 OR profile_of = ?1")
            .bind(kid_id)
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert_eq!(left, 0);
    // The server's activity log says so, without the account.
    let logged: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM activity_log WHERE text = 'Deleted their account' AND user_id IS NULL",
    )
    .fetch_one(&state.db)
    .await
    .unwrap();
    assert_eq!(logged, 1);
}

/// Inserts a remote account (as M5 server-to-server redemption will) and returns (id, token).
pub(crate) async fn remote_user(state: &lithium_server::AppState, username: &str) -> (i64, String) {
    let (id,): (i64,) = sqlx::query_as(
        "INSERT INTO users (kind, username, display_name, role, home_key, home_uid, home_name, created_at)
         VALUES ('remote', ?, 'Adam', 'user', 'adamkey', 'adam-uid', 'Adam''s den', '2026-01-01T00:00:00Z')
         RETURNING id",
    )
    .bind(username)
    .fetch_one(&state.db)
    .await
    .unwrap();
    let token = lithium_server::auth::create_session(&state.db, id, "Adam's server")
        .await
        .unwrap();
    (id, token)
}

#[tokio::test]
async fn accounts_have_uid_and_kind() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    create_user(&app, &owner, "kid", "user").await;
    let users = json(call(&app, Method::GET, "/api/v1/users", Some(&owner), None).await).await;
    let users = users.as_array().unwrap();
    assert!(users.iter().all(|u| u["kind"] == "local"));
    let uids: std::collections::HashSet<_> =
        users.iter().map(|u| u["uid"].as_str().unwrap()).collect();
    assert_eq!(uids.len(), 2);
    assert!(
        uids.iter()
            .all(|uid| uuid::Uuid::parse_str(uid).is_ok_and(|u| u.get_version_num() == 4))
    );
}

#[tokio::test]
async fn remote_accounts_cannot_sign_in_or_change() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (id, adam) = remote_user(&state, "adam@den").await;

    let me = json(call(&app, Method::GET, "/api/v1/me", Some(&adam), None).await).await;
    assert_eq!(
        (me["kind"].as_str(), me["home_name"].as_str()),
        (Some("remote"), Some("Adam's den"))
    );

    // No password sign-in, even with an empty or guessed password.
    for password in ["", PASSWORD] {
        let body = json!({ "username": "adam@den", "password": password });
        let response = call(&app, Method::POST, "/api/v1/auth/login", None, Some(body)).await;
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }

    let uri = format!("/api/v1/users/{id}");
    for body in [json!({ "password": PASSWORD }), json!({ "role": "admin" })] {
        let response = call(&app, Method::PATCH, &uri, Some(&owner), Some(body)).await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    }
    let body = json!({ "current_password": "", "new_password": PASSWORD });
    let response = call(
        &app,
        Method::PUT,
        "/api/v1/me/password",
        Some(&adam),
        Some(body),
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);

    // Renaming is fine.
    let response = call(
        &app,
        Method::PATCH,
        &uri,
        Some(&owner),
        Some(json!({ "display_name": "Adam B." })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
}

#[tokio::test]
async fn remote_account_sees_only_granted_libraries() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (movies, music) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let shared = common::create_library(&app, &owner, "movies", movies.path()).await;
    common::create_library(&app, &owner, "music", music.path()).await;
    let (id, adam) = remote_user(&state, "adam@den").await;

    let access = format!("/api/v1/libraries/{}/access", shared["id"]);
    let response = call(
        &app,
        Method::PUT,
        &access,
        Some(&owner),
        Some(json!({ "user_ids": [id] })),
    )
    .await;
    assert!(response.status().is_success(), "{}", response.status());

    let list = json(call(&app, Method::GET, "/api/v1/libraries", Some(&adam), None).await).await;
    let ids: Vec<_> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|l| l["id"].clone())
        .collect();
    assert_eq!(ids, vec![shared["id"].clone()]);
}

#[tokio::test]
async fn admins_set_a_persons_libraries() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (movies, music, tv) = (
        tempfile::tempdir().unwrap(),
        tempfile::tempdir().unwrap(),
        tempfile::tempdir().unwrap(),
    );
    let a = common::create_library(&app, &owner, "movies", movies.path()).await["id"]
        .as_i64()
        .unwrap();
    let b = common::create_library(&app, &owner, "music", music.path()).await["id"]
        .as_i64()
        .unwrap();
    common::create_library(&app, &owner, "shows", tv.path()).await;
    let (sam_id, sam) = create_user(&app, &owner, "sam", "user").await;
    let (admin_id, admin) = create_user(&app, &owner, "admin", "admin").await;

    let uri = format!("/api/v1/users/{sam_id}/libraries");
    let response = call(
        &app,
        Method::PUT,
        &uri,
        Some(&admin),
        Some(json!({ "library_ids": [b, a, a] })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(json(response).await["library_ids"], json!([a, b]));
    let got = json(call(&app, Method::GET, &uri, Some(&owner), None).await).await;
    assert_eq!(got["library_ids"], json!([a, b]));
    let visible = json(call(&app, Method::GET, "/api/v1/libraries", Some(&sam), None).await).await;
    assert_eq!(visible.as_array().unwrap().len(), 2);

    let bad = call(
        &app,
        Method::PUT,
        &uri,
        Some(&owner),
        Some(json!({ "library_ids": [999] })),
    )
    .await;
    assert_eq!(bad.status(), StatusCode::BAD_REQUEST);
    assert_eq!(
        json(call(&app, Method::GET, &uri, Some(&owner), None).await).await["library_ids"],
        json!([a, b]),
        "unchanged"
    );
    let admin_uri = format!("/api/v1/users/{admin_id}/libraries");
    assert_eq!(
        call(&app, Method::GET, &admin_uri, Some(&owner), None)
            .await
            .status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        call(&app, Method::GET, &uri, Some(&sam), None)
            .await
            .status(),
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn remote_accounts_have_no_profiles_email_or_pin() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (id, adam) = remote_user(&state, "adam@den").await;
    let family = call(&app, Method::GET, "/api/v1/me/profiles", Some(&adam), None).await;
    assert_eq!(json(family).await, serde_json::json!([]));
    let put = call(
        &app,
        Method::PUT,
        "/api/v1/me/profiles/5a5a5a5a-0000",
        Some(&adam),
        Some(serde_json::json!({ "display_name": "Kid", "library_ids": [], "password": "x" })),
    )
    .await;
    assert_eq!(put.status(), StatusCode::FORBIDDEN);
    let uri = format!("/api/v1/users/{id}");
    for body in [
        json!({ "pin": "1234" }),
        json!({ "email": "adam@example.com" }),
    ] {
        let response = call(&app, Method::PATCH, &uri, Some(&owner), Some(body)).await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    }
}
