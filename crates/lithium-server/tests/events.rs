mod common;

use std::net::SocketAddr;
use std::time::Duration;

use futures_util::StreamExt;
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};
use tokio::net::TcpStream;
use tokio::time::timeout;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

type Client = WebSocketStream<MaybeTlsStream<TcpStream>>;

async fn serve(state: AppState) -> SocketAddr {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(axum::serve(listener, build_router(state, None)).into_future());
    addr
}

async fn connect(addr: SocketAddr) -> Client {
    connect_async(format!("ws://{addr}/api/v1/events"))
        .await
        .unwrap()
        .0
}

async fn next_json(client: &mut Client) -> Value {
    let message = timeout(Duration::from_secs(5), client.next())
        .await
        .expect("event within 5 s")
        .unwrap()
        .unwrap();
    serde_json::from_str(message.to_text().unwrap()).unwrap()
}

#[tokio::test]
async fn hello_on_connect() {
    let (state, _dir) = common::state().await;
    let server_id = state.identity.server_id.clone();
    let mut client = connect(serve(state).await).await;

    let hello = next_json(&mut client).await;
    assert_eq!(hello["type"], "hello");
    assert_eq!(hello["data"]["version"], lithium_server::VERSION);
    assert_eq!(hello["data"]["server_id"], server_id.as_str());
}

#[tokio::test]
async fn events_reach_every_client() {
    let (state, _dir) = common::state().await;
    let bus = state.events.clone();
    let addr = serve(state).await;
    let (mut a, mut b) = (connect(addr).await, connect(addr).await);
    next_json(&mut a).await;
    next_json(&mut b).await;

    bus.publish("library.scan", json!({ "progress": 0.5 }));
    let expected = json!({ "type": "library.scan", "data": { "progress": 0.5 } });
    assert_eq!(next_json(&mut a).await, expected);
    assert_eq!(next_json(&mut b).await, expected);
}

#[tokio::test]
async fn slow_client_is_closed_without_slowing_others() {
    const EVENTS: usize = 1500;
    let (state, _dir) = common::state().await;
    let bus = state.events.clone();
    let addr = serve(state).await;
    let (mut slow, mut fast) = (connect(addr).await, connect(addr).await);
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
