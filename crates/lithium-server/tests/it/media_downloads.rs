//! Downloading media: the server switch, each person's permission, links and files.

use crate::common;

use axum::Router;
use axum::http::{Method, StatusCode};
use common::{call, create_user, json, setup_owner};
use lithium_server::build_router;
use serde_json::{Value, json};

async fn me(app: &Router, token: &str) -> Value {
    json(call(app, Method::GET, "/api/v1/me", Some(token), None).await).await
}

async fn allow_downloads(app: &Router, admin: &str, on: bool) {
    let response = call(
        app,
        Method::PUT,
        "/api/v1/settings/server",
        Some(admin),
        Some(json!({ "downloads": on })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(json(response).await["downloads"], on);
}

#[tokio::test]
async fn the_server_switch_and_each_persons_permission_decide() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (_, sam) = create_user(&app, &owner, "sam", "user").await;
    let (robin_id, robin) = create_user(&app, &owner, "robin", "user").await;
    let (friend_id, friend) = crate::users::remote_user(&state, "adam").await;

    // Off on a new server, for everyone.
    let settings = json(
        call(
            &app,
            Method::GET,
            "/api/v1/settings/server",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(settings["downloads"], false);
    assert_eq!(me(&app, &sam).await["can_download"], false);
    assert_eq!(
        me(&app, &sam).await["downloads"],
        true,
        "the household is allowed by default"
    );

    // Only admins turn it on.
    let response = call(
        &app,
        Method::PUT,
        "/api/v1/settings/server",
        Some(&sam),
        Some(json!({ "downloads": true })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    allow_downloads(&app, &owner, true).await;
    assert_eq!(me(&app, &sam).await["can_download"], true);
    assert_eq!(me(&app, &owner).await["can_download"], true);
    // A friend isn't, until allowed.
    assert_eq!(me(&app, &friend).await["can_download"], false);
    let allow = |id: i64, on: bool| {
        let (app, owner) = (app.clone(), owner.clone());
        async move {
            let response = call(
                &app,
                Method::PATCH,
                &format!("/api/v1/users/{id}"),
                Some(&owner),
                Some(json!({ "downloads": on })),
            )
            .await;
            assert_eq!(response.status(), StatusCode::OK);
            json(response).await
        }
    };
    assert_eq!(allow(friend_id, true).await["can_download"], true);
    assert_eq!(me(&app, &friend).await["can_download"], true);
    // Switched off for Robin.
    assert_eq!(allow(robin_id, false).await["downloads"], false);
    assert_eq!(me(&app, &robin).await["can_download"], false);
    // The server switch off: nobody.
    allow_downloads(&app, &owner, false).await;
    assert_eq!(me(&app, &friend).await["can_download"], false);
    assert_eq!(me(&app, &sam).await["can_download"], false);
}
