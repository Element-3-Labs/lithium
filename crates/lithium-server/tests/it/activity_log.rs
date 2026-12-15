use crate::common;

use axum::http::{Method, StatusCode};
use common::{PASSWORD, call, create_user, json, login, setup_owner};
use lithium_server::build_router;
use serde_json::{Value, json as body};

async fn log(app: &axum::Router, token: &str, query: &str) -> Vec<Value> {
    let response = call(
        app,
        Method::GET,
        &format!("/api/v1/server/activity-log{query}"),
        Some(token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    json(response).await.as_array().unwrap().clone()
}

#[tokio::test]
async fn sign_ins_and_admin_changes_are_logged_for_admins() {
    let (state, _data) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (mia_id, _) = create_user(&app, &owner, "mia", "user").await;

    let wrong = body!({ "username": "owner", "password": "not it" });
    let failed = call(&app, Method::POST, "/api/v1/auth/login", None, Some(wrong)).await;
    assert_eq!(failed.status(), StatusCode::UNAUTHORIZED);
    login(&app, "mia", PASSWORD).await;
    let deleted = call(
        &app,
        Method::DELETE,
        &format!("/api/v1/users/{mia_id}"),
        Some(&owner),
        None,
    )
    .await;
    assert!(deleted.status().is_success());

    let lines = log(&app, &owner, "").await;
    let texts: Vec<String> = lines
        .iter()
        .map(|l| {
            format!(
                "{} {} {}",
                l["username"].as_str().unwrap(),
                l["text"].as_str().unwrap(),
                l["target"].as_str().unwrap_or("")
            )
            .trim()
            .to_owned()
        })
        .collect();
    // Newest first: the deletion, mia's sign-in, the failure, then the user added.
    assert_eq!(texts[0], "owner Deleted user mia", "{texts:#?}");
    assert!(
        texts.iter().any(|t| t.starts_with("mia Signed in on")),
        "{texts:#?}"
    );
    assert!(
        texts.contains(&"owner Failed to sign in".to_owned()),
        "{texts:#?}"
    );
    assert!(
        texts.contains(&"owner Added a user".to_owned()),
        "{texts:#?}"
    );
    // mia's lines stay after her account goes, without its id.
    assert!(
        lines
            .iter()
            .filter(|l| l["username"] == "mia")
            .all(|l| l["user_id"].is_null())
    );

    let sign_ins = log(&app, &owner, "?kind=sign_in").await;
    assert!(sign_ins.iter().all(|l| l["kind"] == "sign_in") && sign_ins.len() >= 3);
    let people = log(&app, &owner, "?kind=people").await;
    assert_eq!(people.len(), 2);
    let before = log(
        &app,
        &owner,
        &format!("?before={}", lines.last().unwrap()["at"].as_str().unwrap()),
    )
    .await;
    assert!(before.len() < lines.len());

    let (_, robin) = create_user(&app, &owner, "robin", "user").await;
    let refused = call(
        &app,
        Method::GET,
        "/api/v1/server/activity-log",
        Some(&robin),
        None,
    )
    .await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn every_logged_action_is_an_api_route() {
    let doc: Value = serde_json::from_str(&lithium_server::api::openapi_document()).unwrap();
    for action in lithium_server::audit::ACTIONS {
        let (method, route) = action.route.split_once(' ').unwrap();
        let path = format!("/api/v1{route}");
        assert!(
            doc["paths"][&path][method.to_lowercase()].is_object(),
            "{} is not an API route",
            action.route
        );
    }
}
