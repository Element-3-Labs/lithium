//! Server events, broadcast to WebSocket clients at `/api/v1/events`.

use std::sync::Arc;
use std::time::Duration;

use axum::extract::State;
use axum::extract::ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade};
use axum::response::Response;
use serde_json::{Value, json};
use tokio::sync::{broadcast, watch};
use tokio::time::{Instant, timeout};

use crate::{AppState, VERSION};

/// Events a client may fall behind by before it is disconnected.
const CAPACITY: usize = 1024;
const PING_EVERY: Duration = Duration::from_secs(30);
const PONG_TIMEOUT: Duration = Duration::from_secs(60);
/// A send blocked this long (client not reading) closes the connection.
const SEND_TIMEOUT: Duration = Duration::from_secs(10);

/// WebSocket close codes (RFC 6455 §7.4).
const CLOSE_GOING_AWAY: u16 = 1001;
const CLOSE_TRY_AGAIN_LATER: u16 = 1013;

/// A message for some device sessions only, and those sessions.
type Targeted = (Arc<[i64]>, Arc<str>);

/// Fan-out of server events to every connected client, and of targeted events (casting) to the
/// connections of the device sessions they name.
#[derive(Clone)]
pub struct EventBus {
    tx: broadcast::Sender<Arc<str>>,
    targeted: broadcast::Sender<Targeted>,
    shutdown: Arc<watch::Sender<bool>>,
}

impl Default for EventBus {
    fn default() -> Self {
        Self {
            tx: broadcast::channel(CAPACITY).0,
            targeted: broadcast::channel(CAPACITY).0,
            shutdown: Arc::new(watch::channel(false).0),
        }
    }
}

impl EventBus {
    /// Sends `{"type": kind, "data": data}` to every connected client.
    pub fn publish(&self, kind: &str, data: Value) {
        let message = json!({ "type": kind, "data": data }).to_string();
        // An error only means nobody is listening.
        let _ = self.tx.send(message.into());
    }

    /// Sends `{"type": kind, "data": data}` to the connections of these device sessions only.
    pub fn publish_to(&self, sessions: &[i64], kind: &str, data: Value) {
        let message = json!({ "type": kind, "data": data }).to_string();
        let _ = self.targeted.send((sessions.into(), message.into()));
    }

    /// A receiver of every event published from now on (serialized JSON messages).
    pub fn subscribe(&self) -> broadcast::Receiver<Arc<str>> {
        self.tx.subscribe()
    }

    /// Closes every event connection (server shutdown).
    pub fn shutdown(&self) {
        self.shutdown.send_replace(true);
    }
}

/// Real-time server events over WebSocket.
///
/// The first message is `hello`; every later message is `{"type": string, "data": object}`.
/// Authenticated like the API: the session cookie, or (apps on another origin, which can't set
/// headers on a WebSocket) the subprotocols `lithium` and `bearer.<token>`.
#[utoipa::path(
    get,
    path = "/events",
    tag = "system",
    responses((status = 101, description = "Switching to the WebSocket event stream"))
)]
pub async fn events(
    ws: WebSocketUpgrade,
    State(state): State<AppState>,
    current: crate::auth::CurrentUser,
) -> Response {
    // Apps offer `lithium` next to their `bearer.<token>` protocol; answering with it (never the
    // token) completes the handshake. Browsers on the server's own origin offer none.
    ws.protocols(["lithium"])
        .on_upgrade(move |socket| stream(socket, state, current))
}

async fn stream(mut socket: WebSocket, state: AppState, current: crate::auth::CurrentUser) {
    let mut rx = state.events.tx.subscribe();
    let mut targeted = state.events.targeted.subscribe();
    let session = current.session_id;
    // Withdraws this connection's announcement however the loop ends.
    let mut receiver = Announced {
        receivers: state.receivers.clone(),
        session,
        on: false,
    };
    let local = current.user.kind == crate::auth::UserKind::Local;
    let mut shutdown = state.events.shutdown.subscribe();
    let hello = json!({
        "type": "hello",
        "data": { "version": VERSION, "server_id": state.identity.server_id },
    });
    if !send(&mut socket, Message::Text(hello.to_string().into())).await {
        return;
    }

    let mut ping = tokio::time::interval_at(Instant::now() + PING_EVERY, PING_EVERY);
    let mut last_pong = Instant::now();
    loop {
        tokio::select! {
            event = rx.recv() => match event {
                Ok(message) => {
                    if !send(&mut socket, Message::Text(message.as_ref().into())).await {
                        return;
                    }
                }
                Err(broadcast::error::RecvError::Lagged(_)) => {
                    return close(socket, CLOSE_TRY_AGAIN_LATER, "too far behind, reconnect").await;
                }
                Err(broadcast::error::RecvError::Closed) => return,
            },
            event = targeted.recv() => match event {
                Ok((sessions, message)) if sessions.contains(&session) => {
                    if !send(&mut socket, Message::Text(message.as_ref().into())).await {
                        return;
                    }
                }
                Ok(_) => {}
                Err(broadcast::error::RecvError::Lagged(_)) => {
                    return close(socket, CLOSE_TRY_AGAIN_LATER, "too far behind, reconnect").await;
                }
                Err(broadcast::error::RecvError::Closed) => return,
            },
            incoming = socket.recv() => match incoming {
                Some(Ok(Message::Pong(_))) => last_pong = Instant::now(),
                Some(Ok(Message::Close(_)) | Err(_)) | None => return,
                // `{"type": "receiver", "data": {...}}` announces this device for casting; `null` withdraws.
                Some(Ok(Message::Text(text))) if local => {
                    if let Ok(ClientMessage::Receiver(data)) = serde_json::from_str::<ClientMessage>(&text) {
                        receiver.set(&state, data).await;
                    }
                }
                // Other client messages are reserved for later (subscriptions).
                Some(Ok(_)) => {}
            },
            _ = ping.tick() => {
                if last_pong.elapsed() > PONG_TIMEOUT
                    || !send(&mut socket, Message::Ping(Default::default())).await
                {
                    return;
                }
            }
            // `.is_ok()` drops the non-Send watch guard before the next await.
            _ = async { shutdown.wait_for(|stopping| *stopping).await.is_ok() } => {
                return close(socket, CLOSE_GOING_AWAY, "server shutting down").await;
            }
        }
    }
}

/// Sends one message; `false` when the client is gone or stopped reading.
async fn send(socket: &mut WebSocket, message: Message) -> bool {
    matches!(
        timeout(SEND_TIMEOUT, socket.send(message)).await,
        Ok(Ok(()))
    )
}

async fn close(mut socket: WebSocket, code: u16, reason: &'static str) {
    let frame = CloseFrame {
        code,
        reason: reason.into(),
    };
    let _ = send(&mut socket, Message::Close(Some(frame))).await;
}

/// What a client may send on its event connection.
#[derive(serde::Deserialize)]
#[serde(tag = "type", content = "data", rename_all = "lowercase")]
enum ClientMessage {
    Receiver(Option<crate::api::cast::Announcement>),
}

/// This connection's casting announcement.
struct Announced {
    receivers: Arc<crate::api::cast::Receivers>,
    session: i64,
    on: bool,
}

impl Announced {
    async fn set(&mut self, state: &AppState, data: Option<crate::api::cast::Announcement>) {
        if self.on {
            self.receivers.withdraw(self.session);
            self.on = false;
        }
        if let Some(announcement) = data {
            let name =
                crate::api::cast::receiver_name(state, self.session, &announcement.name).await;
            self.receivers
                .announce(self.session, name, announcement.kind);
            self.on = true;
        }
    }
}

impl Drop for Announced {
    fn drop(&mut self) {
        if self.on {
            self.receivers.withdraw(self.session);
        }
    }
}
