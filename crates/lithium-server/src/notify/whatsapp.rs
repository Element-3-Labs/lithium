//! The server's linked WhatsApp number: linked like WhatsApp Web (a QR code or a pairing code),
//! its session in `whatsapp.db` in the data folder, kept connected; WhatsApp channels send from
//! it. `LITHIUM_FAKE_WHATSAPP=1` swaps the network for a stand-in (tests, e2e): it links in two
//! seconds as +15550100, lists two groups and keeps what it would send.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use serde::Serialize;
use utoipa::ToSchema;
use whatsapp_rust::pair_code::PairCodeOptions;
use whatsapp_rust::prelude::*;

use crate::events::EventBus;

/// Where the linked number stands.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum LinkState {
    #[default]
    Unlinked,
    /// Waiting for the phone: `qr` to scan, or `code` to type.
    Linking,
    Connected,
    /// Linked, the connection lost for now (it reconnects).
    Disconnected,
}

/// The linked number as admins see it.
#[derive(Debug, Clone, Default, Serialize, ToSchema)]
pub struct WhatsAppStatus {
    pub state: LinkState,
    /// The QR code's text, to draw and scan (it changes every few seconds).
    pub qr: Option<String>,
    /// The pairing code to type in WhatsApp.
    pub code: Option<String>,
    /// The linked number: `+` and digits.
    pub number: Option<String>,
    pub error: Option<String>,
}

/// A group of the linked number.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct WhatsAppGroup {
    /// Its id (`…@g.us`).
    pub id: String,
    pub name: String,
}

pub const NOT_LINKED: &str = "No WhatsApp number is linked";

const FAKE_NUMBER: &str = "+15550100";
const FAKE_QR: &str = "2@lithium-fake-whatsapp-qr";

#[derive(Default)]
struct Inner {
    status: WhatsAppStatus,
    client: Option<Arc<Client>>,
    /// Bumped by each link or unlink: what an older client reports is ignored.
    generation: u64,
    /// The stand-in's messages: (to, text).
    sent: Vec<(String, String)>,
}

pub struct WhatsApp {
    path: PathBuf,
    events: EventBus,
    fake: bool,
    inner: Mutex<Inner>,
}

impl WhatsApp {
    /// The session in `data_dir`; the stand-in when `LITHIUM_FAKE_WHATSAPP=1`.
    pub fn new(data_dir: &Path, events: EventBus) -> Arc<Self> {
        let fake = std::env::var("LITHIUM_FAKE_WHATSAPP").is_ok_and(|v| v == "1");
        if fake {
            tracing::warn!("WhatsApp is a stand-in (LITHIUM_FAKE_WHATSAPP): nothing is sent");
        }
        Self::with(data_dir, events, fake)
    }

    /// The stand-in (tests).
    pub fn fake(data_dir: &Path, events: EventBus) -> Arc<Self> {
        Self::with(data_dir, events, true)
    }

    fn with(data_dir: &Path, events: EventBus, fake: bool) -> Arc<Self> {
        Arc::new(Self {
            path: data_dir.join("whatsapp.db"),
            events,
            fake,
            inner: Mutex::default(),
        })
    }

    pub fn status(&self) -> WhatsAppStatus {
        self.lock().status.clone()
    }

    pub fn linked(&self) -> bool {
        matches!(
            self.lock().status.state,
            LinkState::Connected | LinkState::Disconnected
        )
    }

    /// What the stand-in sent: (to, text).
    pub fn sent(&self) -> Vec<(String, String)> {
        self.lock().sent.clone()
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Changes the status (unless a link or unlink came since) and tells the admins' pages.
    fn set(&self, generation: u64, change: impl FnOnce(&mut WhatsAppStatus)) {
        {
            let mut inner = self.lock();
            if inner.generation != generation {
                return;
            }
            change(&mut inner.status);
        }
        // Nothing secret in the event: the page asks for the status.
        self.events
            .publish("whatsapp.changed", serde_json::json!({}));
    }

    /// At start: connects the session an earlier link saved.
    pub fn start(self: &Arc<Self>) {
        if self.fake || !self.path.exists() {
            return;
        }
        let this = Arc::clone(self);
        tokio::spawn(async move {
            if let Err(e) = this.connect(None, true).await {
                tracing::warn!(error = %e, "WhatsApp not connected");
            }
        });
    }

    /// Starts linking a number: a QR code to scan, or with `phone` (digits) a pairing code.
    pub async fn link(self: &Arc<Self>, phone: Option<String>) -> Result<(), String> {
        if self.linked() {
            return Err("A number is already linked: unlink it first".into());
        }
        self.stop().await;
        if !self.fake {
            return self.connect(phone, false).await;
        }
        let generation = self.lock().generation;
        self.set(generation, |s| {
            *s = WhatsAppStatus {
                state: LinkState::Linking,
                qr: Some(FAKE_QR.into()),
                code: phone.map(|_| "FAKE1234".into()),
                ..Default::default()
            }
        });
        let this = Arc::clone(self);
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_secs(2)).await;
            this.set(generation, |s| {
                *s = WhatsAppStatus {
                    state: LinkState::Connected,
                    number: Some(FAKE_NUMBER.into()),
                    ..Default::default()
                }
            });
        });
        Ok(())
    }

    /// Runs a client on `whatsapp.db`. `resume`: only a session already linked.
    async fn connect(self: &Arc<Self>, phone: Option<String>, resume: bool) -> Result<(), String> {
        let generation = self.lock().generation;
        let store = SqliteStore::open(&self.path.to_string_lossy())
            .await
            .map_err(|e| format!("The WhatsApp session can't be opened: {e}"))?;
        let this = Arc::clone(self);
        let mut builder = Bot::builder()
            .with_backend(store)
            .skip_history_sync()
            .on_event_for(
                &[
                    EventKind::PairingQrCode,
                    EventKind::PairingCode,
                    EventKind::PairingCodeError,
                    EventKind::Connected,
                    EventKind::Disconnected,
                    EventKind::LoggedOut,
                ],
                move |event, client| {
                    this.event(generation, &event, &client);
                    async {}
                },
            );
        if let Some(phone) = phone {
            builder = builder.with_pair_code(PairCodeOptions {
                phone_number: phone,
                ..Default::default()
            });
        }
        let bot = builder
            .build()
            .await
            .map_err(|e| format!("WhatsApp can't start: {e}"))?;
        let client = bot.client();
        let number = client.pn().map(|pn| format!("+{}", pn.user));
        if resume && number.is_none() {
            // Saved by a link that didn't finish: nothing to resume.
            drop(bot);
            self.forget(generation);
            return Ok(());
        }
        {
            let mut inner = self.lock();
            if inner.generation != generation {
                return Ok(());
            }
            inner.client = Some(client);
        }
        self.set(generation, |s| {
            *s = if resume {
                WhatsAppStatus {
                    state: LinkState::Disconnected,
                    number,
                    error: Some("Connecting…".into()),
                    ..Default::default()
                }
            } else {
                WhatsAppStatus {
                    state: LinkState::Linking,
                    ..Default::default()
                }
            }
        });
        let handle = bot.spawn();
        let this = Arc::clone(self);
        tokio::spawn(async move {
            let _ = handle.await;
            // Stopped, not by a link or unlink: a link not finished in time, or a lasting failure.
            this.set(generation, |s| {
                if s.state == LinkState::Linking {
                    *s = WhatsAppStatus::default();
                } else {
                    s.state = LinkState::Disconnected;
                    s.error = Some("WhatsApp stopped: restart the server".into());
                }
            });
        });
        Ok(())
    }

    fn event(self: &Arc<Self>, generation: u64, event: &Event, client: &Client) {
        match event {
            Event::PairingQrCode(qr) => self.set(generation, |s| {
                s.state = LinkState::Linking;
                s.qr = Some(qr.code.clone());
            }),
            Event::PairingCode(pc) => self.set(generation, |s| {
                s.state = LinkState::Linking;
                s.code = Some(pc.code.clone());
            }),
            Event::PairingCodeError(_) => self.set(generation, |s| {
                s.code = None;
                s.error = Some(
                    "WhatsApp gave no pairing code: check the number, or scan the QR code".into(),
                );
            }),
            Event::Connected(_) => self.set(generation, |s| {
                *s = WhatsAppStatus {
                    state: LinkState::Connected,
                    number: client.pn().map(|pn| format!("+{}", pn.user)),
                    ..Default::default()
                }
            }),
            Event::Disconnected(_) => self.set(generation, |s| {
                if s.state == LinkState::Connected {
                    s.state = LinkState::Disconnected;
                    s.error = Some("The connection was lost: reconnecting…".into());
                }
            }),
            Event::LoggedOut(_) => {
                // Unlinked from the phone: the session is worth nothing now.
                tracing::warn!("WhatsApp logged out (unlinked from the phone)");
                let this = Arc::clone(self);
                tokio::spawn(async move {
                    if this.lock().generation == generation {
                        this.unlink().await;
                    }
                });
            }
            _ => {}
        }
    }

    /// Unlinks the number: logs out (when connected) and deletes the session.
    pub async fn unlink(&self) {
        let client = self.lock().client.clone();
        if let Some(client) = client
            && client.is_logged_in()
        {
            // Also removes the device from the phone's Linked devices; the file goes anyway.
            let _ = client.logout().await;
        }
        self.stop().await;
        let generation = self.lock().generation;
        self.forget(generation);
    }

    /// Stops the running client, if any.
    async fn stop(&self) {
        let client = {
            let mut inner = self.lock();
            inner.generation += 1;
            inner.client.take()
        };
        if let Some(client) = client {
            let _ = client.shutdown().await;
        }
    }

    /// Back to unlinked: the session file goes.
    fn forget(&self, generation: u64) {
        if !self.fake {
            for suffix in ["", "-wal", "-shm"] {
                let mut path = self.path.clone().into_os_string();
                path.push(suffix);
                let _ = std::fs::remove_file(path);
            }
        }
        self.set(generation, |s| *s = WhatsAppStatus::default());
    }

    /// The client when linked and connected (`None`: the stand-in); why not otherwise.
    fn connected(&self) -> Result<Option<Arc<Client>>, String> {
        let inner = self.lock();
        match (inner.status.state, &inner.client) {
            (LinkState::Connected, client) => Ok(client.clone()),
            (LinkState::Disconnected, _) => {
                Err("The server's WhatsApp is disconnected for now".into())
            }
            _ => Err(NOT_LINKED.into()),
        }
    }

    /// The linked number's groups, by name.
    pub async fn groups(&self) -> Result<Vec<WhatsAppGroup>, String> {
        let Some(client) = self.connected()? else {
            let group = |id: &str, name: &str| WhatsAppGroup {
                id: id.into(),
                name: name.into(),
            };
            return Ok(vec![
                group("120363000000000001@g.us", "Family"),
                group("120363000000000002@g.us", "Movie night"),
            ]);
        };
        let mut groups: Vec<WhatsAppGroup> = client
            .groups()
            .list_participating()
            .await
            .map_err(|e| format!("WhatsApp didn't list the groups: {e}"))?
            .into_iter()
            .map(|g| WhatsAppGroup {
                id: g.id.to_string(),
                name: g.subject.unwrap_or_else(|| g.id.user.to_string()),
            })
            .collect();
        groups.sort_by_key(|g| g.name.to_lowercase());
        Ok(groups)
    }

    /// Sends `text` to `to`: a phone number (`+` and digits), or a group id (`…@g.us`); with
    /// `image` (a JPEG), as the picture with `text` for its caption.
    pub async fn send(&self, to: &str, text: &str, image: Option<&[u8]>) -> Result<(), String> {
        let jid: Jid = if to.ends_with("@g.us") {
            to.parse()
                .map_err(|_| "This group id isn't valid".to_string())?
        } else {
            Jid::pn(to.trim_start_matches('+'))
        };
        let Some(client) = self.connected()? else {
            self.lock().sent.push((jid.to_string(), text.to_owned()));
            return Ok(());
        };
        if jid.is_pn() {
            let found = client
                .contacts()
                .is_on_whatsapp(std::slice::from_ref(&jid))
                .await
                .map_err(|e| format!("WhatsApp didn't answer: {e}"))?;
            if !found.iter().any(|r| r.is_registered) {
                return Err("This number isn't on WhatsApp".into());
            }
        }
        let sent = match image {
            None => client.send_text(jid, text).await,
            Some(image) => {
                let upload = client
                    .upload(
                        image.to_vec(),
                        whatsapp_rust::download::MediaType::Image,
                        whatsapp_rust::UploadOptions::new(),
                    )
                    .await
                    .map_err(|e| format!("WhatsApp didn't take the picture: {e}"))?;
                let mut options = whatsapp_rust::media::ImageOptions::default();
                options.caption = Some(text.to_owned());
                let message = whatsapp_rust::media::image_message(upload, options);
                client.send_message(jid, message).await
            }
        };
        sent.map(|_| ())
            .map_err(|e| format!("WhatsApp refused: {e}"))
    }
}
