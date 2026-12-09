//! The open apps followed by API tokens (Home Assistant): a `control` token's event connection
//! gets its person's `app.report`s, and lists and commands those apps; other scopes and other
//! people get nothing.

use crate::common::{self, call, json};
use crate::events::{Client, connect, next_json, serve};

use axum::http::{Method, StatusCode};
use futures_util::SinkExt;
use lithium_server::build_router;
use serde_json::{Value, json};
use std::time::Duration;
use tokio_tungstenite::tungstenite::Message;

async fn token(app: &axum::Router, device: &str, scope: &str) -> String {
    let response = call(
        app,
        Method::POST,
        "/api/v1/me/tokens",
        Some(device),
        Some(json!({ "name": "Home Assistant", "scope": scope })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::CREATED);
    json(response).await["secret"].as_str().unwrap().to_owned()
}

/// The next `app.report` on `client`.
async fn next_report(client: &mut Client) -> Value {
    loop {
        let event = next_json(client).await;
        if event["type"] == "app.report" {
            return event["data"].clone();
        }
    }
}

/// Whether `client` gets an `app.report` within 300 ms.
async fn hears_a_report(client: &mut Client) -> bool {
    tokio::time::timeout(Duration::from_millis(300), next_report(client))
        .await
        .is_ok()
}

#[tokio::test]
async fn control_tokens_follow_their_persons_apps_only() {
    let (state, _dir) = common::state().await;
    let server = serve(state.clone()).await;
    let app = build_router(state.clone(), None);
    let owner = server.1.clone();
    let control = token(&app, &owner, "control").await;
    let read = token(&app, &owner, "read").await;
    let (_, sam) = common::create_user(&app, &owner, "sam", "user").await;
    let sams_control = token(&app, &sam, "control").await;

    // Home Assistant's connections, and Sam's; each follows from its hello on.
    let mut hub = connect(&(server.0, control.clone())).await;
    let mut reader = connect(&(server.0, read.clone())).await;
    let mut sams_hub = connect(&(server.0, sams_control.clone())).await;
    for client in [&mut hub, &mut reader, &mut sams_hub] {
        assert_eq!(next_json(client).await["type"], "hello");
    }

    // The owner's desktop plays a song.
    let mut desktop = connect(&server).await;
    assert_eq!(next_json(&mut desktop).await["type"], "hello");
    desktop
        .send(Message::text(
            json!({ "type": "app", "data": { "page": "/", "actions": [], "agents": true,
            "playing": { "ref": "s-k-1", "title": "Out of It", "subtitle": "Brad Sucks · Out of It",
                "poster": "/api/v1/items/3/images/poster", "kind": "music", "position": 72.0,
                "at": 0, "duration": 200.0, "paused": false, "volume": 0.5,
                "can": { "next": true, "previous": true, "seek": true } } } })
            .to_string(),
        ))
        .await
        .unwrap();

    // The control token hears it live.
    let pushed = next_report(&mut hub).await;
    assert_eq!(pushed["report"]["playing"]["title"], "Out of It");
    assert_eq!(pushed["report"]["playing"]["volume"], 0.5);
    let id = pushed["id"].as_i64().unwrap();

    // A read token and another person's control token hear nothing.
    assert!(
        !hears_a_report(&mut reader).await,
        "a read token got app.report"
    );
    assert!(
        !hears_a_report(&mut sams_hub).await,
        "Sam's token got the owner's app.report"
    );
    assert_eq!(
        json(call(&app, Method::GET, "/api/v1/apps", Some(&sams_control), None).await).await,
        json!([])
    );

    // The control token lists the app and pauses it; the app is told an agent asks.
    let apps = json(call(&app, Method::GET, "/api/v1/apps", Some(&control), None).await).await;
    assert_eq!(apps[0]["id"], id);
    assert_eq!(apps[0]["report"]["playing"]["title"], "Out of It");
    let sent = {
        let (app, control) = (app.clone(), control.clone());
        tokio::spawn(async move {
            call(
                &app,
                Method::POST,
                &format!("/api/v1/apps/{id}/command"),
                Some(&control),
                Some(json!({ "type": "player", "command": "pause" })),
            )
            .await
            .status()
        })
    };
    let command = loop {
        let event = next_json(&mut desktop).await;
        if event["type"] == "app.command" {
            break event;
        }
    };
    assert_eq!(command["data"]["from"], "agent");
    assert_eq!(
        command["data"]["command"],
        json!({ "type": "player", "command": "pause" })
    );
    desktop
        .send(Message::text(
            json!({ "type": "reply", "data": { "id": command["data"]["id"], "ok": true,
                "report": { "page": "/", "actions": [], "playing": null } } })
            .to_string(),
        ))
        .await
        .unwrap();
    assert_eq!(sent.await.unwrap(), StatusCode::OK);
    // The reply's report is pushed too.
    assert!(next_report(&mut hub).await["report"]["playing"].is_null());

    // Neither a read token nor Sam commands it.
    for (who, expected) in [
        (&read, StatusCode::FORBIDDEN),
        (&sams_control, StatusCode::NOT_FOUND),
    ] {
        assert_eq!(
            call(
                &app,
                Method::POST,
                &format!("/api/v1/apps/{id}/command"),
                Some(who),
                Some(json!({ "type": "player", "command": "play" })),
            )
            .await
            .status(),
            expected
        );
    }

    // The app closes: the control token hears it go, and nobody else does.
    drop(desktop);
    let gone = next_report(&mut hub).await;
    assert_eq!(gone["id"], id);
    assert!(gone["report"].is_null());
    assert!(!hears_a_report(&mut reader).await);
    assert!(!hears_a_report(&mut sams_hub).await);
}

#[tokio::test]
async fn a_closed_token_connection_stops_following() {
    let (state, _dir) = common::state().await;
    let server = serve(state.clone()).await;
    let app = build_router(state.clone(), None);
    let control = token(&app, &server.1, "control").await;

    // Two connections of one token: closing one keeps the other following.
    let mut first = connect(&(server.0, control.clone())).await;
    let mut second = connect(&(server.0, control.clone())).await;
    for client in [&mut first, &mut second] {
        assert_eq!(next_json(client).await["type"], "hello");
    }
    drop(first);
    tokio::time::sleep(Duration::from_millis(100)).await;

    let mut desktop = connect(&server).await;
    assert_eq!(next_json(&mut desktop).await["type"], "hello");
    desktop
        .send(Message::text(
            json!({ "type": "app", "data": { "page": "/", "actions": [] } }).to_string(),
        ))
        .await
        .unwrap();
    assert_eq!(next_report(&mut second).await["report"]["page"], "/");
}
