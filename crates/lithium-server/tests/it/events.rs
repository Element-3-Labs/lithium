use crate::common;

use std::net::SocketAddr;
use std::time::Duration;

use futures_util::StreamExt;
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};
use tokio::net::TcpStream;
use tokio::time::timeout;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::{Error, Message};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

pub(crate) type Client = WebSocketStream<MaybeTlsStream<TcpStream>>;

/// Serves the app on a real port and returns its address and an owner token.
pub(crate) async fn serve(state: AppState) -> (SocketAddr, String) {
    let app = build_router(state, None);
    let token = common::setup_owner(&app).await;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(axum::serve(listener, app).into_future());
    (addr, token)
}

pub(crate) async fn connect((addr, token): &(SocketAddr, String)) -> Client {
    let mut request = format!("ws://{addr}/api/v1/events")
        .into_client_request()
        .unwrap();
    request
        .headers_mut()
        .insert("authorization", format!("Bearer {token}").parse().unwrap());
    connect_async(request).await.unwrap().0
}

/// The next event, past "activity": the jobs page's refresh ping, which background work sends at any time.
pub(crate) async fn next_json(client: &mut Client) -> Value {
    loop {
        let message = timeout(Duration::from_secs(5), client.next())
            .await
            .expect("event within 5 s")
            .unwrap()
            .unwrap();
        let event: Value = serde_json::from_str(message.to_text().unwrap()).unwrap();
        if event["type"] != "activity" {
            return event;
        }
    }
}

#[tokio::test]
async fn unauthenticated_connection_is_refused() {
    let (state, _dir) = common::state().await;
    let (addr, _) = serve(state).await;
    match connect_async(format!("ws://{addr}/api/v1/events")).await {
        Err(Error::Http(response)) => assert_eq!(response.status(), 401),
        other => panic!("expected HTTP 401, got {other:?}"),
    }
}

#[tokio::test]
async fn hello_on_connect() {
    let (state, _dir) = common::state().await;
    let server_id = state.identity.server_id.clone();
    let mut client = connect(&serve(state).await).await;

    let hello = next_json(&mut client).await;
    assert_eq!(hello["type"], "hello");
    assert_eq!(hello["data"]["version"], lithium_server::VERSION);
    assert_eq!(hello["data"]["server_id"], server_id.as_str());
}

#[tokio::test]
async fn events_reach_every_client() {
    let (state, _dir) = common::state().await;
    let bus = state.events.clone();
    let server = serve(state).await;
    let (mut a, mut b) = (connect(&server).await, connect(&server).await);
    next_json(&mut a).await;
    next_json(&mut b).await;

    bus.publish("library.scan", json!({ "progress": 0.5 }));
    let expected = json!({ "type": "library.scan", "data": { "progress": 0.5 } });
    assert_eq!(next_json(&mut a).await, expected);
    assert_eq!(next_json(&mut b).await, expected);
}

#[tokio::test]
async fn a_new_playlist_is_told_to_the_other_apps() {
    let (state, _dir) = common::state().await;
    let server = serve(state).await;
    let mut other = connect(&server).await;
    next_json(&mut other).await;

    let (addr, token) = &server;
    let made: Value = reqwest::Client::new()
        .post(format!("http://{addr}/api/v1/playlists"))
        .bearer_auth(token)
        .json(&json!({ "name": "Road trip" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let told = loop {
        let event = next_json(&mut other).await;
        if event["type"] != "me.synced" {
            break event;
        }
    };
    assert_eq!(
        told,
        json!({ "type": "playlist.changed", "data": { "id": made["id"] } })
    );
}

#[tokio::test]
async fn slow_client_is_closed_without_slowing_others() {
    const EVENTS: usize = 1500;
    let (state, _dir) = common::state().await;
    let bus = state.events.clone();
    let server = serve(state).await;
    let (mut slow, mut fast) = (connect(&server).await, connect(&server).await);
    next_json(&mut slow).await;
    next_json(&mut fast).await;

    // `slow` stops reading; large payloads fill its socket buffers quickly.
    let payload = "x".repeat(32 * 1024);
    for i in 0..EVENTS {
        bus.publish("tick", json!({ "i": i, "payload": payload }));
        assert_eq!(next_json(&mut fast).await["data"]["i"], i);
    }

    // `slow` now receives what was buffered, then a "try again later" close.
    let mut received = 0;
    let close_code = loop {
        match timeout(Duration::from_secs(15), slow.next()).await.unwrap() {
            Some(Ok(Message::Text(_))) => received += 1,
            Some(Ok(Message::Close(Some(frame)))) => break u16::from(frame.code),
            other => panic!("unexpected message: {other:?}"),
        }
    };
    assert_eq!(close_code, 1013);
    assert!(
        received < EVENTS,
        "slow client received all {received} events"
    );
}
