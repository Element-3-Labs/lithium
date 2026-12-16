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
const CLOSE_POLICY: u16 = 1008;
const CLOSE_TRY_AGAIN_LATER: u16 = 1013;

/// A message for some device sessions only, and those sessions.
pub(crate) type Targeted = (Arc<[i64]>, Arc<str>);

/// Fan-out of server events to every connected client, and of targeted events (casting) to the
/// connections of the device sessions they name.
#[derive(Clone)]
pub struct EventBus {
    tx: broadcast::Sender<Arc<str>>,
    pub(crate) targeted: broadcast::Sender<Targeted>,
    shutdown: Arc<watch::Sender<bool>>,
    /// Open connections per device session.
    open: Arc<std::sync::Mutex<std::collections::HashMap<i64, usize>>>,
}

/// Counts a connection of a device session while it lasts.
struct Open {
    open: Arc<std::sync::Mutex<std::collections::HashMap<i64, usize>>>,
    session: i64,
}

impl Drop for Open {
    fn drop(&mut self) {
        let mut open = self.open.lock().expect("open lock");
        if let Some(n) = open.get_mut(&self.session) {
            *n -= 1;
            if *n == 0 {
                open.remove(&self.session);
            }
        }
    }
}

impl Default for EventBus {
    fn default() -> Self {
        Self {
            tx: broadcast::channel(CAPACITY).0,
            targeted: broadcast::channel(CAPACITY).0,
            shutdown: Arc::new(watch::channel(false).0),
            open: Arc::default(),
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

    /// Whether a device session has its app connected now.
    pub fn is_open(&self, session: i64) -> bool {
        self.open.lock().expect("open lock").contains_key(&session)
    }

    fn opened(&self, session: i64) -> Open {
        *self
            .open
            .lock()
            .expect("open lock")
            .entry(session)
            .or_default() += 1;
        Open {
            open: self.open.clone(),
            session,
        }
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
///
/// An API token with the `control` scope (or `manage`, `full`) also gets `app.report`,
/// `{"id": app id, "report": AppReport}`, each time one of its person's open apps reports what it
/// shows and plays; `report` is null when the app closes. See `/apps`.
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
    let _open = state.events.opened(session);
    // Withdraws this connection's announcement however the loop ends.
    let mut receiver = Announced {
        receivers: state.receivers.clone(),
        session,
        on: false,
    };
    let local = current.user.kind == crate::auth::UserKind::Local;
    // Agents command apps: signed-in apps of local accounts, never another API token.
    let mut app = Reported {
        apps: state.apps.clone(),
        events: state.events.clone(),
        session,
        on: false,
    };
    let controllable = local && current.scope.is_none();
    // API tokens that may command apps (`control` and up) follow their person's apps' reports;
    // `read` tokens don't.
    use crate::auth::Scope;
    let _watching = (local
        && matches!(
            current.scope,
            Some(Scope::Control | Scope::Manage | Scope::Full)
        ))
    .then(|| Watching::new(state.apps.clone(), session, current.user.id));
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
                // `{"type": "app", ...}` reports what the app shows and plays; `null` withdraws.
                // `{"type": "reply", ...}` answers an `app.command`.
                Some(Ok(Message::Text(text))) if local && text.len() <= 32 * 1024 => match serde_json::from_str::<ClientMessage>(&text) {
                    Ok(ClientMessage::Receiver(data)) => receiver.set(&state, data).await,
                    Ok(ClientMessage::App(report)) if controllable => app.set(&state, &current, report).await,
                    Ok(ClientMessage::Reply(reply)) if controllable => state.apps.answer(&state.events, session, *reply),
                    _ => {}
                },
                // Other client messages are reserved for later (subscriptions).
                Some(Ok(_)) => {}
            },
            _ = ping.tick() => {
                // Signed in when it opened; a token revoked since hears nothing more.
                if !crate::auth::session_lives(&state.db, session).await {
                    return close(socket, CLOSE_POLICY, "signed out").await;
                }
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
    App(Option<Box<crate::api::apps::AppReport>>),
    Reply(Box<crate::api::apps::Reply>),
}

/// This connection's app report, for agents and the person's other apps.
struct Reported {
    apps: Arc<crate::api::apps::Apps>,
    events: EventBus,
    session: i64,
    on: bool,
}

impl Reported {
    async fn set(
        &mut self,
        state: &AppState,
        current: &crate::auth::CurrentUser,
        report: Option<Box<crate::api::apps::AppReport>>,
    ) {
        match report {
            Some(report) => {
                let device = crate::api::cast::receiver_name(state, self.session, "").await;
                let user = (current.user.id, current.user.display_name.clone());
                self.apps
                    .report(&self.events, self.session, user, device, *report, !self.on);
                self.on = true;
            }
            None if self.on => {
                self.apps.withdraw(&self.events, self.session);
                self.on = false;
            }
            None => {}
        }
    }
}

impl Drop for Reported {
    fn drop(&mut self) {
        if self.on {
            self.apps.withdraw(&self.events, self.session);
        }
    }
}

/// An API token's connection following its person's apps, while it lasts.
struct Watching {
    apps: Arc<crate::api::apps::Apps>,
    session: i64,
}

impl Watching {
    fn new(apps: Arc<crate::api::apps::Apps>, session: i64, user: i64) -> Self {
        apps.watch(session, user);
        Self { apps, session }
    }
}

impl Drop for Watching {
    fn drop(&mut self) {
        self.apps.unwatch(self.session);
    }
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
