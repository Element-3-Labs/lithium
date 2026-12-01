//! Casting: targeted events, receivers, and playing on another screen for its caster.

use crate::common;
use crate::events::{connect, next_json, serve};

use std::time::Duration;

use futures_util::StreamExt;
use lithium_server::build_router;
use serde_json::json;
use tokio::time::timeout;

/// The id of the device session holding `token`'s sign-in (the newest of the owner's).
async fn newest_session(state: &lithium_server::AppState) -> i64 {
    sqlx::query_scalar("SELECT max(id) FROM sessions")
        .fetch_one(&state.db)
        .await
        .unwrap()
}

#[tokio::test]
async fn targeted_events_reach_only_their_sessions() {
    let (state, _dir) = common::state().await;
    let server = serve(state.clone()).await;
    let first_session = newest_session(&state).await;
    // A second device of the same account.
    let second_token = common::login(
        &build_router(state.clone(), None),
        "owner",
        common::PASSWORD,
    )
    .await;
    let second = (server.0, second_token);
    let mut a = connect(&server).await;
    let mut b = connect(&second).await;
    assert_eq!(next_json(&mut a).await["type"], "hello");
    assert_eq!(next_json(&mut b).await["type"], "hello");

    state
        .events
        .publish_to(&[first_session], "cast.play", json!({ "item_id": 1 }));
    state
        .events
        .publish("library.scan", json!({ "library_id": 2 }));

    // The first device gets both (in any order: they travel apart); the second only the broadcast.
    let mut got = vec![
        next_json(&mut a).await["type"].clone(),
        next_json(&mut a).await["type"].clone(),
    ];
    got.sort_by_key(|t| t.to_string());
    assert_eq!(got, [json!("cast.play"), json!("library.scan")]);
    assert_eq!(next_json(&mut b).await["type"], "library.scan");
    let nothing = timeout(Duration::from_millis(300), b.next()).await;
    assert!(nothing.is_err(), "the second device got more: {nothing:?}");
}

/// Lists receivers as `token`.
async fn receivers(app: &axum::Router, token: &str) -> serde_json::Value {
    common::json(
        common::call(
            app,
            axum::http::Method::GET,
            "/api/v1/cast/receivers",
            Some(token),
            None,
        )
        .await,
    )
    .await
}

#[tokio::test]
async fn the_household_sees_its_screens_and_friends_do_not() {
    use futures_util::SinkExt;
    use tokio_tungstenite::tungstenite::Message;

    let (state, _dir) = common::state().await;
    let server = serve(state.clone()).await;
    let app = build_router(state.clone(), None);
    let (_, sam) = common::create_user(&app, &server.1, "sam", "user").await;
    let (_, friend) = crate::users::remote_user(&state, "adam").await;

    // The owner's TV announces itself.
    let mut tv = connect(&server).await;
    next_json(&mut tv).await;
    tv.send(Message::Text(
        json!({ "type": "receiver", "data": { "name": "Living room TV", "kind": "tv" } })
            .to_string()
            .into(),
    ))
    .await
    .unwrap();
    let listed = || async {
        for _ in 0..50 {
            let found = receivers(&app, &sam).await;
            if found.as_array().is_some_and(|r| !r.is_empty()) {
                return found;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        receivers(&app, &sam).await
    };
    let found = listed().await;
    assert_eq!(found[0]["name"], "Living room TV");
    assert_eq!(found[0]["kind"], "tv");
    assert_eq!(found[0]["this_device"], false);
    // The TV itself sees it as its own.
    assert_eq!(receivers(&app, &server.1).await[0]["this_device"], true);
    // A friend sees nothing; a friend's own announcement is ignored.
    assert_eq!(receivers(&app, &friend).await, json!([]));

    // Closed: gone.
    tv.close(None).await.unwrap();
    drop(tv);
    let mut gone = false;
    for _ in 0..100 {
        if receivers(&app, &sam).await == json!([]) {
            gone = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert!(gone, "the closed TV is still listed");
}
