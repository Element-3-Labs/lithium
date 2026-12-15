use crate::common;
use crate::events::{Client, connect, next_json, serve};

use axum::http::{Method, StatusCode};
use lithium_server::build_router;
use serde_json::json;

/// The next event past the socket's greeting.
async fn next(client: &mut Client) -> serde_json::Value {
    loop {
        let event = next_json(client).await;
        if event["type"] != "hello" {
            return event;
        }
    }
}

/// The first event of `kind` matching `wanted` (earlier changes are passed by).
async fn until(
    client: &mut Client,
    kind: &str,
    wanted: impl Fn(&serde_json::Value) -> bool,
) -> serde_json::Value {
    loop {
        let event = next(client).await;
        if event["type"] == kind && wanted(&event["data"]) {
            return event;
        }
    }
}

/// Two people watch a film together: a code joins, play and seek reach both, a buffering member
/// holds everyone, an invite reaches the other's open app, and the group ends with its last member.
#[tokio::test]
async fn two_people_follow_one_group() {
    let (state, _dir) = common::state().await;
    let library: i64 = sqlx::query_scalar("INSERT INTO libraries (name, kind, created_at, last_scan_at) VALUES ('Films', 'movies', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z') RETURNING id")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let film: i64 = sqlx::query_scalar(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at)
         VALUES (?, 'movie', 'Arrival', 'Arrival', 'movie:arrival', '2026-01-01T00:00:00Z') RETURNING id",
    )
    .bind(library)
    .fetch_one(&state.db)
    .await
    .unwrap();
    let artist: i64 = sqlx::query_scalar(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at)
         VALUES (?, 'artist', 'Someone', 'Someone', 'artist:someone', '2026-01-01T00:00:00Z') RETURNING id",
    )
    .bind(library)
    .fetch_one(&state.db)
    .await
    .unwrap();
    let app = build_router(state.clone(), None);
    let server = serve(state.clone()).await;
    let owner = server.1.clone();
    let (sam, sam_token) = common::create_user(&app, &owner, "sam", "user").await;
    let call = |token: &str, method: Method, uri: String, body: Option<serde_json::Value>| {
        let (app, token) = (app.clone(), token.to_owned());
        async move { common::call(&app, method, &uri, Some(&token), body).await }
    };

    // Only films and episodes are watched together.
    let response = call(
        &owner,
        Method::POST,
        "/api/v1/together".into(),
        Some(json!({ "item_id": artist })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);

    let response = call(
        &owner,
        Method::POST,
        "/api/v1/together".into(),
        Some(json!({ "item_id": film, "position": 12.0 })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let started = common::json(response).await;
    let code = started["group"]["code"].as_str().unwrap().to_owned();
    assert_eq!(started["group"]["title"], "Arrival");
    assert_eq!(started["group"]["host"], started["me"]);
    assert_eq!(started["group"]["playing"], true);

    // Sam can't see the film's library yet: the code finds nothing for them.
    let join = json!({ "code": code.to_lowercase() });
    let response = call(
        &sam_token,
        Method::POST,
        "/api/v1/together/join".into(),
        Some(join.clone()),
    )
    .await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
    sqlx::query("INSERT INTO library_access (library_id, user_id) VALUES (?, ?)")
        .bind(library)
        .bind(sam)
        .execute(&state.db)
        .await
        .unwrap();

    // Sam, with an app open, is invited and joins with the code (any case).
    let invitees = common::json(
        call(
            &owner,
            Method::GET,
            "/api/v1/together/invitees".into(),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(invitees, json!([{ "id": sam, "name": "sam" }]));
    let mut sams_app = connect(&(server.0, sam_token.clone())).await;
    let response = call(
        &owner,
        Method::POST,
        format!("/api/v1/together/{code}/invite"),
        Some(json!({ "user_id": sam })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    let invite = next(&mut sams_app).await;
    assert_eq!(invite["type"], "together.invite");
    assert_eq!(invite["data"]["code"], code);
    assert_eq!(invite["data"]["item_id"], film);
    assert_eq!(invite["data"]["from"], "Owner");

    let mut owners_app = connect(&server).await;
    let response = call(
        &sam_token,
        Method::POST,
        "/api/v1/together/join".into(),
        Some(join),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let joined = common::json(response).await;
    let sams_key = joined["me"].as_str().unwrap().to_owned();
    assert_eq!(joined["group"]["members"].as_array().unwrap().len(), 2);
    let event = next(&mut owners_app).await;
    assert_eq!(event["type"], "together");
    assert_eq!(event["data"]["members"][1]["name"], "sam");

    // Sam plays from 30 s: the owner hears it, from Sam.
    let response = call(
        &sam_token,
        Method::POST,
        format!("/api/v1/together/{code}"),
        Some(json!({ "playing": true, "position": 30.0 })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let event = next(&mut owners_app).await;
    assert_eq!(event["data"]["playing"], true);
    // Playing: it has moved on a hair since.
    let position = event["data"]["position"].as_f64().unwrap();
    assert!((30.0..31.0).contains(&position), "{position}");
    assert_eq!(event["data"]["by"], sams_key);

    // The owner buffers: everyone waits, then goes on.
    call(
        &owner,
        Method::POST,
        format!("/api/v1/together/{code}"),
        Some(json!({ "buffering": true })),
    )
    .await;
    until(&mut sams_app, "together", |g| g["waiting"] == true).await;
    call(
        &owner,
        Method::POST,
        format!("/api/v1/together/{code}"),
        Some(json!({ "buffering": false })),
    )
    .await;
    until(&mut sams_app, "together", |g| {
        g["waiting"] == false && g["by"] != sams_key.as_str()
    })
    .await;

    // Someone outside the group can neither change it nor wait on it as a linked server.
    let (_, kim_token) = common::create_user(&app, &owner, "kim", "user").await;
    sqlx::query("INSERT INTO library_access (library_id, user_id) SELECT ?, id FROM users WHERE username = 'kim'")
        .bind(library)
        .execute(&state.db)
        .await
        .unwrap();
    let response = call(
        &kim_token,
        Method::POST,
        format!("/api/v1/together/{code}"),
        Some(json!({ "playing": false, "position": 1.0 })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    let response = call(
        &kim_token,
        Method::GET,
        format!("/api/v1/together/{code}/wait?since=0"),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);

    // The owner leaves: Sam hosts; Sam leaves: the group is gone.
    let response = call(
        &owner,
        Method::POST,
        format!("/api/v1/together/{code}/leave"),
        Some(json!({})),
    )
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    until(&mut sams_app, "together", |g| {
        g["host"] == sams_key.as_str() && g["members"].as_array().unwrap().len() == 1
    })
    .await;
    let response = call(
        &sam_token,
        Method::POST,
        format!("/api/v1/together/{code}/leave"),
        Some(json!({})),
    )
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    until(&mut sams_app, "together.ended", |g| {
        g["code"] == code.as_str()
    })
    .await;
    let response = call(
        &sam_token,
        Method::GET,
        format!("/api/v1/together/{code}"),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
}
