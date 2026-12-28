//! Agents: API tokens and their scopes, the MCP endpoint, and commanding open apps.

use crate::common::{self, call, json};
use crate::events::{connect, next_json, serve};

use axum::http::{Method, StatusCode};
use futures_util::SinkExt;
use lithium_server::{build_router, logbuffer};
use serde_json::{Value, json};
use tokio_tungstenite::tungstenite::Message;
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;

async fn token(app: &axum::Router, device: &str, scope: &str) -> String {
    let response = call(
        app,
        Method::POST,
        "/api/v1/me/tokens",
        Some(device),
        Some(json!({ "name": format!("{scope} agent"), "scope": scope, "expires_days": 30 })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::CREATED);
    json(response).await["secret"].as_str().unwrap().to_owned()
}

async fn status(
    app: &axum::Router,
    method: Method,
    uri: &str,
    token: &str,
    body: Option<Value>,
) -> StatusCode {
    call(app, method, uri, Some(token), body).await.status()
}

#[tokio::test]
async fn tokens_act_within_their_scope_until_revoked_or_expired() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = common::setup_owner(&app).await;
    let read = token(&app, &owner, "read").await;
    let control = token(&app, &owner, "control").await;
    let full = token(&app, &owner, "full").await;

    assert_eq!(
        status(&app, Method::GET, "/api/v1/libraries", &read, None).await,
        StatusCode::OK
    );
    let refused = call(
        &app,
        Method::POST,
        "/api/v1/playlists",
        Some(&read),
        Some(json!({ "name": "Mix" })),
    )
    .await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);
    assert!(
        json(refused).await["detail"]
            .as_str()
            .unwrap()
            .contains("read scope")
    );

    assert!(
        status(
            &app,
            Method::POST,
            "/api/v1/playlists",
            &control,
            Some(json!({ "name": "Mix" }))
        )
        .await
        .is_success()
    );
    assert_eq!(
        status(
            &app,
            Method::POST,
            "/api/v1/libraries/1/scan",
            &control,
            None
        )
        .await,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        status(&app, Method::GET, "/api/v1/users", &full, None).await,
        StatusCode::OK
    );

    // Tokens never make or revoke tokens, and aren't listed as devices.
    assert_eq!(
        status(
            &app,
            Method::POST,
            "/api/v1/me/tokens",
            &full,
            Some(json!({ "name": "x", "scope": "read" }))
        )
        .await,
        StatusCode::FORBIDDEN
    );
    let tokens = json(call(&app, Method::GET, "/api/v1/me/tokens", Some(&owner), None).await).await;
    assert_eq!(tokens.as_array().unwrap().len(), 3);
    assert!(tokens[0].get("secret").is_none());
    let devices =
        json(call(&app, Method::GET, "/api/v1/me/devices", Some(&owner), None).await).await;
    assert_eq!(devices.as_array().unwrap().len(), 1);
    // Signing out the other devices leaves tokens alone.
    call(
        &app,
        Method::DELETE,
        "/api/v1/me/devices",
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(
        status(&app, Method::GET, "/api/v1/libraries", &read, None).await,
        StatusCode::OK
    );

    let read_id = tokens
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["scope"] == "read")
        .unwrap()["id"]
        .as_i64()
        .unwrap();
    assert_eq!(
        status(
            &app,
            Method::DELETE,
            &format!("/api/v1/me/tokens/{read_id}"),
            &owner,
            None
        )
        .await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        status(&app, Method::GET, "/api/v1/libraries", &read, None).await,
        StatusCode::UNAUTHORIZED
    );

    sqlx::query("UPDATE sessions SET expires_at = '2000-01-01T00:00:00Z' WHERE kind = 'api' AND scope = 'control'")
        .execute(&state.db).await.unwrap();
    assert_eq!(
        status(&app, Method::GET, "/api/v1/libraries", &control, None).await,
        StatusCode::UNAUTHORIZED
    );

    assert_eq!(
        status(
            &app,
            Method::POST,
            "/api/v1/me/tokens",
            &owner,
            Some(json!({ "name": " ", "scope": "read" }))
        )
        .await,
        StatusCode::BAD_REQUEST
    );
}

async fn rpc(
    app: &axum::Router,
    token: Option<&str>,
    method: &str,
    params: Value,
) -> (StatusCode, Value) {
    let response = call(
        app,
        Method::POST,
        "/mcp",
        token,
        Some(json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params })),
    )
    .await;
    let status = response.status();
    (
        status,
        if status == StatusCode::OK {
            json(response).await
        } else {
            Value::Null
        },
    )
}

#[tokio::test]
async fn mcp_tools_call_the_api_with_the_tokens_rights() {
    let _ = tracing_subscriber::registry()
        .with(logbuffer::BufferLayer::new(&[logbuffer::recent()]))
        .try_init();
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = common::setup_owner(&app).await;
    let read = token(&app, &owner, "read").await;

    assert_eq!(
        rpc(&app, None, "ping", json!({})).await.0,
        StatusCode::UNAUTHORIZED
    );

    let (_, init) = rpc(
        &app,
        Some(&read),
        "initialize",
        json!({ "protocolVersion": "2025-03-26" }),
    )
    .await;
    assert_eq!(init["result"]["protocolVersion"], "2025-03-26");
    assert_eq!(init["result"]["serverInfo"]["name"], "lithium");
    let (_, init) = rpc(
        &app,
        Some(&read),
        "initialize",
        json!({ "protocolVersion": "1999-01-01" }),
    )
    .await;
    assert_eq!(init["result"]["protocolVersion"], "2025-06-18");

    let notified = call(
        &app,
        Method::POST,
        "/mcp",
        Some(&read),
        Some(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })),
    )
    .await;
    assert_eq!(notified.status(), StatusCode::ACCEPTED);

    let (_, list) = rpc(&app, Some(&read), "tools/list", json!({})).await;
    let names: Vec<&str> = list["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["name"].as_str().unwrap())
        .collect();
    for name in [
        "search",
        "list_libraries",
        "list_apps",
        "app_command",
        "api_call",
        "api_operations",
    ] {
        assert!(names.contains(&name), "{name}");
    }

    let (_, libraries) = rpc(
        &app,
        Some(&read),
        "tools/call",
        json!({ "name": "list_libraries", "arguments": {} }),
    )
    .await;
    assert_eq!(libraries["result"]["isError"], false);
    assert_eq!(libraries["result"]["content"][0]["text"], "[]");

    // The token's scope holds through every tool.
    let (_, made) = rpc(
        &app,
        Some(&read),
        "tools/call",
        json!({ "name": "create_playlist", "arguments": { "name": "Mix" } }),
    )
    .await;
    assert_eq!(made["result"]["isError"], true);
    assert!(
        made["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .starts_with("403")
    );
    let (_, made) = rpc(&app, Some(&read), "tools/call",
        json!({ "name": "api_call", "arguments": { "method": "POST", "path": "/playlists?private=words", "body": { "name": "Mix" } } })).await;
    assert_eq!(made["result"]["isError"], true);
    // What an agent asks to change is in the log: which request, not what it held.
    let lines = logbuffer::recent().after(0);
    let line = lines
        .iter()
        .rfind(|l| l.message == "agent request")
        .expect("the agent's request");
    for part in ["POST", "/playlists", "status=403"] {
        assert!(line.fields.contains(part), "{part} in {}", line.fields);
    }
    assert!(!line.fields.contains("private") && !line.fields.contains("Mix"));

    let (_, ops) = rpc(
        &app,
        Some(&read),
        "tools/call",
        json!({ "name": "api_operations", "arguments": { "tag": "playlists" } }),
    )
    .await;
    assert!(
        ops["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("POST /playlists")
    );

    let (_, unknown) = rpc(&app, Some(&read), "resources/list", json!({})).await;
    assert_eq!(unknown["error"]["code"], -32601);
}

#[tokio::test]
async fn agents_command_the_apps_they_may_see() {
    let (state, _dir) = common::state().await;
    let server = serve(state.clone()).await;
    let app = build_router(state.clone(), None);
    let owner = &server.1;
    let control = token(&app, owner, "control").await;

    // The owner's app reports what it shows.
    let mut client = connect(&server).await;
    assert_eq!(next_json(&mut client).await["type"], "hello");
    client.send(Message::text(json!({ "type": "app", "data": {
        "page": "/", "title": null, "now_playing": "Sintel", "actions": [{ "id": "play", "label": "Play" }] } }).to_string()))
        .await.unwrap();
    let apps = loop {
        let apps = json(call(&app, Method::GET, "/api/v1/apps", Some(&control), None).await).await;
        if !apps.as_array().unwrap().is_empty() {
            break apps;
        }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    };
    assert_eq!(apps[0]["mine"], true);
    assert_eq!(apps[0]["report"]["now_playing"], "Sintel");
    let id = apps[0]["id"].as_i64().unwrap();

    // A command reaches the app, and its answer comes back.
    let sent = {
        let (app, control) = (app.clone(), control.clone());
        tokio::spawn(async move {
            json(
                call(
                    &app,
                    Method::POST,
                    &format!("/api/v1/apps/{id}/command"),
                    Some(&control),
                    Some(json!({ "type": "navigate", "path": "/search?q=sintel" })),
                )
                .await,
            )
            .await
        })
    };
    let command = next_json(&mut client).await;
    assert_eq!(command["type"], "app.command");
    assert_eq!(
        command["data"]["command"],
        json!({ "type": "navigate", "path": "/search?q=sintel" })
    );
    assert_eq!(command["data"]["by"], "control agent");
    client
        .send(Message::text(
            json!({ "type": "reply", "data": {
        "id": command["data"]["id"], "ok": true, "message": "Opened Search",
        "report": { "page": "/search?q=sintel", "actions": [] } } })
            .to_string(),
        ))
        .await
        .unwrap();
    let result = sent.await.unwrap();
    assert_eq!(result["ok"], true);
    assert_eq!(result["report"]["page"], "/search?q=sintel");

    assert_eq!(
        status(
            &app,
            Method::POST,
            &format!("/api/v1/apps/{id}/command"),
            &control,
            Some(json!({ "type": "player", "command": "explode" }))
        )
        .await,
        StatusCode::BAD_REQUEST
    );

    // Another person neither sees nor commands it; an admin does, with a full token only.
    let (_, sam) = common::create_user(&app, owner, "sam", "user").await;
    assert_eq!(
        json(call(&app, Method::GET, "/api/v1/apps", Some(&sam), None).await).await,
        json!([])
    );
    assert_eq!(
        status(
            &app,
            Method::POST,
            &format!("/api/v1/apps/{id}/command"),
            &sam,
            Some(json!({ "type": "say", "text": "pause" }))
        )
        .await,
        StatusCode::NOT_FOUND
    );
    let (_, admin) = common::create_user(&app, owner, "ada", "admin").await;
    let admin_control = token(&app, &admin, "control").await;
    let admin_full = token(&app, &admin, "full").await;
    assert_eq!(
        json(
            call(
                &app,
                Method::GET,
                "/api/v1/apps",
                Some(&admin_control),
                None
            )
            .await
        )
        .await,
        json!([])
    );
    let seen = json(call(&app, Method::GET, "/api/v1/apps", Some(&admin_full), None).await).await;
    assert_eq!(seen[0]["mine"], false);

    // Gone with its connection.
    drop(client);
    for _ in 0..100 {
        if json(call(&app, Method::GET, "/api/v1/apps", Some(&control), None).await).await
            == json!([])
        {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    panic!("the app stayed listed after disconnecting");
}

#[tokio::test]
async fn manage_tokens_run_the_server_but_not_its_settings() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = common::setup_owner(&app).await;
    let manage = token(&app, &owner, "manage").await;
    let control = token(&app, &owner, "control").await;

    // Past the scope check: the handlers answer (here, about things that don't exist).
    for (method, uri) in [
        (Method::POST, "/api/v1/downloads/999/pause"),
        (Method::POST, "/api/v1/requests/999/refuse"),
        (Method::POST, "/api/v1/activity/nothing/cancel"),
    ] {
        assert_ne!(
            status(&app, method.clone(), uri, &manage, Some(json!({}))).await,
            StatusCode::FORBIDDEN,
            "{uri}"
        );
        assert_eq!(
            status(&app, method, uri, &control, Some(json!({}))).await,
            StatusCode::FORBIDDEN,
            "{uri}"
        );
    }
    assert_eq!(
        status(
            &app,
            Method::PUT,
            "/api/v1/settings/metadata",
            &manage,
            Some(json!({}))
        )
        .await,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        status(&app, Method::DELETE, "/api/v1/libraries/1", &manage, None).await,
        StatusCode::FORBIDDEN
    );

    // Only admins make one.
    let (_, sam) = common::create_user(&app, &owner, "sam", "user").await;
    let refused = call(
        &app,
        Method::POST,
        "/api/v1/me/tokens",
        Some(&sam),
        Some(json!({ "name": "x", "scope": "manage" })),
    )
    .await;
    assert_eq!(refused.status(), StatusCode::BAD_REQUEST);
}

/// What `connect` opens for a device token other than the owner's first one.
async fn connect_as(addr: std::net::SocketAddr, token: &str) -> crate::events::Client {
    connect(&(addr, token.to_owned())).await
}

async fn report(client: &mut crate::events::Client, paused: bool) {
    client
        .send(Message::text(
            json!({ "type": "app", "data": { "page": "/", "actions": [], "agents": false,
            "playing": { "ref": "track:1", "title": "Out of It", "subtitle": "Brad Sucks", "kind": "music",
                "position": 72.0, "at": 0, "duration": 200.0, "paused": paused, "volume": 1.0,
                "can": { "next": true }, "queue": ["track:1", "track:2"], "index": 0 } } })
            .to_string(),
        ))
        .await
        .unwrap();
}

#[tokio::test]
async fn a_persons_apps_follow_and_command_each_other_only() {
    let (state, _dir) = common::state().await;
    let server = serve(state.clone()).await;
    let app = build_router(state.clone(), None);
    let owner = server.1.clone();
    let laptop = common::login(&app, "owner", common::PASSWORD).await;
    let (_, sam) = common::create_user(&app, &owner, "sam", "user").await;
    let (_, ada) = common::create_user(&app, &owner, "ada", "admin").await;

    let mut desktop = connect(&server).await;
    let mut other = connect_as(server.0, &laptop).await;
    let mut sams = connect_as(server.0, &sam).await;
    for client in [&mut desktop, &mut other, &mut sams] {
        assert_eq!(next_json(client).await["type"], "hello");
    }
    // The laptop reports first, so it is listed when the desktop's report fans out.
    report(&mut other, true).await;
    report(&mut sams, false).await;
    // Let both land before the desktop reports.
    tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    report(&mut desktop, false).await;

    // The laptop follows the desktop live; the server's clock replaced the far-off `at`.
    let event = loop {
        let event = next_json(&mut other).await;
        if event["type"] == "app.report" {
            break event;
        }
    };
    assert_eq!(event["data"]["report"]["playing"]["title"], "Out of It");
    assert!(event["data"]["report"]["playing"]["at"].as_i64().unwrap() > 0);
    let desktop_id = event["data"]["id"].as_i64().unwrap();

    // The laptop lists only its person's apps and seeks the desktop: the command says it's from an app.
    let apps = json(call(&app, Method::GET, "/api/v1/apps", Some(&laptop), None).await).await;
    assert!(apps.as_array().unwrap().iter().all(|a| a["mine"] == true));
    let mut own: Vec<bool> = apps
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a["this_app"].as_bool().unwrap())
        .collect();
    own.sort_unstable();
    assert_eq!(own, [false, true], "the laptop is told which app is itself");
    let sent = {
        let (app, laptop) = (app.clone(), laptop.clone());
        tokio::spawn(async move {
            call(
                &app,
                Method::POST,
                &format!("/api/v1/apps/{desktop_id}/command"),
                Some(&laptop),
                Some(json!({ "type": "player", "command": "seek", "position": 600.0 })),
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
    assert_eq!(command["data"]["from"], "app");
    assert_eq!(
        command["data"]["command"],
        json!({ "type": "player", "command": "seek", "position": 600.0 })
    );
    desktop
        .send(Message::text(
            json!({ "type": "reply", "data": { "id": command["data"]["id"], "ok": true } })
                .to_string(),
        ))
        .await
        .unwrap();
    assert_eq!(sent.await.unwrap(), StatusCode::OK);

    // Bad values never reach the app.
    for bad in [
        json!({ "type": "player", "command": "volume", "level": 3.0 }),
        json!({ "type": "player", "command": "seek", "position": -1.0 }),
        json!({ "type": "play", "items": ["track:1"], "index": 1 }),
        json!({ "type": "queue", "action": "move", "index": 1, "refs": ["s-k-1"] }),
        json!({ "type": "queue", "action": "remove" }),
        json!({ "type": "queue", "action": "shred" }),
    ] {
        assert_eq!(
            status(
                &app,
                Method::POST,
                &format!("/api/v1/apps/{desktop_id}/command"),
                &laptop,
                Some(bad)
            )
            .await,
            StatusCode::BAD_REQUEST
        );
    }

    // An admin's own app neither lists nor commands another person's app.
    let listed = json(call(&app, Method::GET, "/api/v1/apps", Some(&ada), None).await).await;
    assert_eq!(listed, json!([]));
    assert_eq!(
        status(
            &app,
            Method::POST,
            &format!("/api/v1/apps/{desktop_id}/command"),
            &ada,
            Some(json!({ "type": "player", "command": "pause" }))
        )
        .await,
        StatusCode::NOT_FOUND
    );

    // Sam heard nothing about the owner's apps; the laptop hears the desktop go away.
    drop(desktop);
    let gone = loop {
        let event = next_json(&mut other).await;
        if event["type"] == "app.report" && event["data"]["report"].is_null() {
            break event;
        }
    };
    assert_eq!(gone["data"]["id"], desktop_id);
    let quiet = tokio::time::timeout(std::time::Duration::from_millis(300), async {
        loop {
            let event = next_json(&mut sams).await;
            if event["type"] == "app.report" {
                return event;
            }
        }
    })
    .await;
    assert!(quiet.is_err(), "Sam got another person's app.report");
}
