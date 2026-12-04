use crate::common;

use axum::http::{Method, StatusCode};
use common::{call, create_user, json, setup_owner};
use lithium_server::build_router;
use serde_json::json;

#[tokio::test]
async fn each_person_keeps_their_sidebar() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (_, sam) = create_user(&app, &owner, "sam", "user").await;
    let get = |token: String| {
        let app = app.clone();
        async move {
            json(call(&app, Method::GET, "/api/v1/me/sidebar", Some(&token), None).await).await
        }
    };

    let first = get(owner.clone()).await;
    assert_eq!(
        first,
        json!({ "order": [], "hidden": [], "playlists_open": true })
    );

    let mine = json!({ "order": ["lib:k:3", "home", "playlists"], "hidden": ["lib:k:7"], "playlists_open": false });
    let response = call(
        &app,
        Method::PUT,
        "/api/v1/me/sidebar",
        Some(&owner),
        Some(mine.clone()),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(get(owner.clone()).await, mine);
    assert_eq!(
        get(sam.clone()).await["order"],
        json!([]),
        "sam keeps their own"
    );

    let long = "x".repeat(121);
    for bad in [
        json!({ "order": [long], "hidden": [] }),
        json!({ "order": [""], "hidden": [] }),
        json!({ "order": "home" }),
    ] {
        let status = call(
            &app,
            Method::PUT,
            "/api/v1/me/sidebar",
            Some(&owner),
            Some(bad.clone()),
        )
        .await
        .status();
        assert!(
            matches!(
                status,
                StatusCode::BAD_REQUEST | StatusCode::UNPROCESSABLE_ENTITY
            ),
            "{bad}: {status}"
        );
    }
    assert_eq!(get(owner).await, mine, "a refused one changes nothing");
}
