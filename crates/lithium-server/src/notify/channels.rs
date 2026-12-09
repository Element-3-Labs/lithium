//! One sender per channel kind. Each answers a short error a person can act on.

use lettre::message::header::ContentType;
use lettre::message::{Attachment, Mailbox, MultiPart, SinglePart};
use lettre::transport::smtp::authentication::Credentials;
use lettre::transport::smtp::client::{Tls, TlsParameters};
use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use super::{ChannelRow, Notice, payload};
use crate::AppState;

/// A channel's settings that aren't secret.
#[derive(Debug, Clone, Default, Serialize, Deserialize, ToSchema)]
pub struct ChannelConfig {
    /// Telegram: the chat to write to.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chat_id: Option<String>,
    /// Email: the address to write to.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub address: Option<String>,
    /// ntfy: the topic.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub topic: Option<String>,
    /// ntfy: a server of its own (default ntfy.sh).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub server: Option<String>,
    /// WhatsApp (a person's): the phone number, `+` and its digits.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub phone: Option<String>,
    /// WhatsApp (the server's): the group's id, `…@g.us`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
}

/// The text of a message: its title (with its emoji), then its body.
// shortcut: no link in chat or email messages, as the server knows no public web address to make
// `notice.link` absolute; add one once a server URL setting exists (webhooks and devices get the path).
fn text(notice: &Notice) -> String {
    if notice.body.is_empty() {
        notice.heading()
    } else {
        format!("{}\n{}", notice.heading(), notice.body)
    }
}

/// A header value: plain ASCII as is, anything else as an RFC 2047 encoded word (ntfy decodes it).
fn header_text(text: &str) -> String {
    use base64::Engine;
    if text.chars().all(|c| c.is_ascii() && !c.is_ascii_control()) {
        return text.to_owned();
    }
    let clean: String = text.chars().filter(|c| !c.is_control()).collect();
    format!(
        "=?UTF-8?B?{}?=",
        base64::engine::general_purpose::STANDARD.encode(clean)
    )
}

/// The picture as a multipart file.
fn jpeg(image: &[u8]) -> reqwest::multipart::Part {
    reqwest::multipart::Part::bytes(image.to_vec())
        .file_name("lithium.jpg")
        .mime_str("image/jpeg")
        .expect("a valid type")
}

/// Delivers `notice` on `channel`, with its picture where the channel takes one; when sending the
/// picture fails, once more as text.
pub async fn deliver(
    state: &AppState,
    channel: &ChannelRow,
    notice: &Notice,
) -> Result<(), String> {
    match notice.image.as_deref() {
        Some(image) => match deliver_as(state, channel, notice, Some(image)).await {
            Err(e) => {
                tracing::debug!(error = e, "picture not sent: as text");
                deliver_as(state, channel, notice, None).await
            }
            ok => ok,
        },
        None => deliver_as(state, channel, notice, None).await,
    }
}

/// Why a person's channel can't write to an address on the server's own network.
pub const OWN_NETWORK: &str = "The address points at the server's own network";

/// Whether `url`'s host is, or resolves to, an address of the server's own network: loopback,
/// private, link-local, unique-local, shared (CGNAT) or unspecified.
// shortcut: checked before connecting, so a name that resolves differently a moment later still
// passes; pinning the checked address into the connection would close that gap.
pub async fn on_own_network(url: &str) -> bool {
    let Ok(parsed) = reqwest::Url::parse(url) else {
        return false;
    };
    let port = parsed.port_or_known_default().unwrap_or(443);
    let Some(host) = parsed.host_str() else {
        return false;
    };
    let addresses: Vec<std::net::IpAddr> =
        match host.trim_matches(['[', ']']).parse::<std::net::IpAddr>() {
            Ok(ip) => vec![ip],
            Err(_) => match tokio::net::lookup_host((host, port)).await {
                Ok(found) => found.map(|a| a.ip()).collect(),
                Err(_) => return false,
            },
        };
    addresses.into_iter().any(local_address)
}

fn local_address(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v4) => {
            let [a, b, ..] = v4.octets();
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_broadcast()
                || (a == 100 && (64..128).contains(&b))
        }
        std::net::IpAddr::V6(v6) => {
            let first = v6.segments()[0];
            v6.is_loopback()
                || v6.is_unspecified()
                || (first & 0xfe00) == 0xfc00
                || (first & 0xffc0) == 0xfe80
                || v6
                    .to_ipv4_mapped()
                    .is_some_and(|v4| local_address(v4.into()))
        }
    }
}

async fn deliver_as(
    state: &AppState,
    channel: &ChannelRow,
    notice: &Notice,
    image: Option<&[u8]>,
) -> Result<(), String> {
    let config: ChannelConfig = serde_json::from_str(&channel.config).unwrap_or_default();
    let secret = || -> Result<String, String> {
        let sealed = channel
            .secret
            .as_deref()
            .ok_or("Its token or address is missing: enter it again")?;
        state
            .shares
            .secrets
            .open(sealed)
            .map_err(|_| "Its saved token can't be read: enter it again".to_string())
    };
    // A person's channel (not an admin's) writes only outside the server's network.
    if !(channel.local_ok || state.notify.local_ok) {
        let target = match channel.kind.as_str() {
            "discord" | "slack" | "webhook" => Some(secret()?),
            "ntfy" => Some(
                config
                    .server
                    .clone()
                    .unwrap_or_else(|| state.notify.ntfy_server.clone()),
            ),
            _ => None,
        };
        if let Some(target) = target
            && on_own_network(&target).await
        {
            return Err(OWN_NETWORK.into());
        }
    }
    let http = &state.notify.http;
    let response = match (channel.kind.as_str(), image) {
        ("telegram", None) => {
            let url = format!("{}/bot{}/sendMessage", state.notify.telegram_api, secret()?);
            let chat = config.chat_id.as_deref().unwrap_or_default();
            http.post(url)
                .json(&serde_json::json!({ "chat_id": chat, "text": text(notice) }))
                .send()
                .await
        }
        ("telegram", Some(image)) => {
            let url = format!("{}/bot{}/sendPhoto", state.notify.telegram_api, secret()?);
            let chat = config.chat_id.clone().unwrap_or_default();
            // Captions hold 1024 characters.
            let mut caption = text(notice);
            if caption.chars().count() > 1024 {
                caption = format!("{}…", truncate(&caption, 1023));
            }
            let form = reqwest::multipart::Form::new()
                .text("chat_id", chat)
                .text("caption", caption)
                .part("photo", jpeg(image));
            http.post(url).multipart(form).send().await
        }
        ("discord", None) => {
            http.post(secret()?)
                .json(&serde_json::json!({ "content": text(notice) }))
                .send()
                .await
        }
        ("discord", Some(image)) => {
            let form = reqwest::multipart::Form::new()
                .text(
                    "payload_json",
                    serde_json::json!({ "content": text(notice) }).to_string(),
                )
                .part("files[0]", jpeg(image));
            http.post(secret()?).multipart(form).send().await
        }
        ("slack", _) => {
            http.post(secret()?)
                .json(&serde_json::json!({ "text": text(notice) }))
                .send()
                .await
        }
        ("webhook", _) => http.post(secret()?).json(&payload(notice)).send().await,
        ("ntfy", image) => {
            let server = config
                .server
                .as_deref()
                .unwrap_or(&state.notify.ntfy_server);
            let topic = config.topic.as_deref().unwrap_or_default();
            let url = format!("{}/{topic}", server.trim_end_matches('/'));
            let mut request = match image {
                // An attachment is the body; the text goes in the Message header.
                Some(image) => http
                    .put(url)
                    .header("Filename", "lithium.jpg")
                    .header("Message", header_text(&notice.body))
                    .body(image.to_vec()),
                None => http.post(url).body(notice.body.clone()),
            }
            .header("Title", header_text(&notice.heading()));
            if channel.secret.is_some() {
                request = request.bearer_auth(secret()?);
            }
            request.send().await
        }
        ("email", image) => {
            return email(
                state,
                config.address.as_deref().unwrap_or_default(),
                &notice.heading(),
                &notice.body,
                image,
            )
            .await;
        }
        // Text only: no poster (see notify::whatsapp).
        ("whatsapp", _) => {
            let to = config
                .phone
                .as_deref()
                .or(config.group.as_deref())
                .unwrap_or_default();
            return state.whatsapp.send(to, &text(notice)).await;
        }
        ("device", _) => {
            // Shown while the device's app is open; nothing to report otherwise.
            if let Some(session) = channel.session_id {
                state
                    .events
                    .publish_to(&[session], "notification", payload(notice));
            }
            return Ok(());
        }
        (other, _) => return Err(format!("Unknown channel {other}")),
    };
    let response = response.map_err(|e| {
        if e.is_timeout() {
            "It didn't answer in time".to_string()
        } else {
            "It can't be reached".to_string()
        }
    })?;
    if response.status().is_success() {
        return Ok(());
    }
    let status = response.status();
    // Telegram and the others say why in their answer: keep a short part of it.
    let said = response.text().await.unwrap_or_default();
    let reason = serde_json::from_str::<serde_json::Value>(&said)
        .ok()
        .and_then(|v| {
            v.get("description")
                .or_else(|| v.get("message"))
                .and_then(|d| d.as_str())
                .map(str::to_owned)
        })
        .unwrap_or_else(|| status.canonical_reason().unwrap_or("refused").to_owned());
    Err(format!("{} ({})", truncate(&reason, 200), status.as_u16()))
}

fn truncate(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

/// The server's email settings (`settings` rows; the password sealed).
#[derive(Debug, Clone, Default, Serialize, Deserialize, ToSchema)]
pub struct Smtp {
    pub host: String,
    pub port: u16,
    /// `starttls` (default), `tls` or `none`.
    pub security: String,
    #[serde(default)]
    pub user: Option<String>,
    /// The sender: `Lithium <lithium@example.com>` or an address.
    pub from: String,
}

const SMTP_KEY: &str = "smtp";
const SMTP_PASSWORD: &str = "smtp_password";

pub async fn smtp(state: &AppState) -> sqlx::Result<Option<Smtp>> {
    let saved: Option<String> = sqlx::query_scalar("SELECT value FROM settings WHERE key = ?")
        .bind(SMTP_KEY)
        .fetch_optional(&state.db)
        .await?;
    Ok(saved.and_then(|s| serde_json::from_str(&s).ok()))
}

pub async fn smtp_password_set(state: &AppState) -> sqlx::Result<bool> {
    Ok(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM settings WHERE key = ?")
            .bind(SMTP_PASSWORD)
            .fetch_one(&state.db)
            .await?
            > 0,
    )
}

/// Saves the email settings; a `password` of `None` keeps the saved one, `Some("")` removes it.
pub async fn save_smtp(
    state: &AppState,
    smtp: &Smtp,
    password: Option<&str>,
) -> anyhow::Result<()> {
    let mut tx = state.db.begin().await?;
    sqlx::query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
        .bind(SMTP_KEY)
        .bind(serde_json::to_string(smtp)?)
        .execute(&mut *tx)
        .await?;
    match password.map(str::trim) {
        None => {}
        Some("") => {
            sqlx::query("DELETE FROM settings WHERE key = ?")
                .bind(SMTP_PASSWORD)
                .execute(&mut *tx)
                .await?;
        }
        Some(password) => {
            sqlx::query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
                .bind(SMTP_PASSWORD)
                .bind(state.shares.secrets.seal(password)?)
                .execute(&mut *tx)
                .await?;
        }
    }
    tx.commit().await?;
    Ok(())
}

/// The message an email channel sends.
pub fn message(
    from: &str,
    to: &str,
    title: &str,
    body: &str,
    image: Option<&[u8]>,
) -> Result<Message, String> {
    let from: Mailbox = from
        .parse()
        .map_err(|_| "The server's sender address isn't valid".to_string())?;
    let to: Mailbox = to
        .parse()
        .map_err(|_| "This address isn't valid".to_string())?;
    let text = if body.is_empty() { title } else { body };
    let logo = Attachment::new_inline(super::email::LOGO_ID.to_owned()).body(
        super::email::LOGO.to_vec(),
        ContentType::parse("image/png").expect("a valid type"),
    );
    let mut related = MultiPart::related()
        .singlepart(SinglePart::html(super::email::html(
            title,
            body,
            image.is_some(),
        )))
        .singlepart(logo);
    if let Some(image) = image {
        related = related.singlepart(
            Attachment::new_inline(super::email::PICTURE_ID.to_owned()).body(
                image.to_vec(),
                ContentType::parse("image/jpeg").expect("a valid type"),
            ),
        );
    }
    Message::builder()
        .from(from)
        .to(to)
        .subject(title)
        .multipart(
            MultiPart::alternative()
                .singlepart(SinglePart::plain(text.to_owned()))
                .multipart(related),
        )
        .map_err(|e| e.to_string())
}

/// Sends one email through the server's SMTP settings.
pub async fn email(
    state: &AppState,
    to: &str,
    title: &str,
    body: &str,
    image: Option<&[u8]>,
) -> Result<(), String> {
    let smtp = smtp(state)
        .await
        .map_err(|e| e.to_string())?
        .ok_or("The server's email isn't set up")?;
    let message = message(&smtp.from, to, title, body, image)?;
    let tls = || TlsParameters::new(smtp.host.clone()).map_err(|e| e.to_string());
    let mut builder = AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(&smtp.host)
        .port(smtp.port)
        .timeout(Some(std::time::Duration::from_secs(10)));
    builder = match smtp.security.as_str() {
        "tls" => builder.tls(Tls::Wrapper(tls()?)),
        "none" => builder.tls(Tls::None),
        _ => builder.tls(Tls::Required(tls()?)),
    };
    if let Some(user) = smtp.user.as_deref().filter(|u| !u.is_empty()) {
        let sealed: Option<String> = sqlx::query_scalar("SELECT value FROM settings WHERE key = ?")
            .bind(SMTP_PASSWORD)
            .fetch_optional(&state.db)
            .await
            .map_err(|e| e.to_string())?;
        let password =
            match sealed {
                Some(sealed) => state.shares.secrets.open(&sealed).map_err(|_| {
                    "The saved SMTP password can't be read: enter it again".to_string()
                })?,
                None => String::new(),
            };
        builder = builder.credentials(Credentials::new(user.to_owned(), password));
    }
    builder
        .build()
        .send(message)
        .await
        .map(|_| ())
        .map_err(|e| format!("The mail server refused: {}", truncate(&e.to_string(), 200)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_email_message() {
        let built = message(
            "Lithium <lithium@example.com>",
            "alex@example.com",
            "Request available",
            "Dune is here",
            None,
        )
        .unwrap();
        let raw = String::from_utf8(built.formatted()).unwrap();
        assert!(raw.contains("From: Lithium <lithium@example.com>"));
        assert!(raw.contains("To: alex@example.com"));
        assert!(raw.contains("Subject: Request available"));
        assert!(raw.contains("Dune is here"));
        // Plain text and HTML, the logo inside the email.
        assert!(raw.contains("multipart/alternative"));
        assert!(raw.contains("text/html"));
        assert!(raw.contains("Content-ID: <logo>"));
        assert!(!raw.contains("Content-ID: <picture>"));
        assert!(message("nope", "alex@example.com", "t", "b", None).is_err());
        assert!(message("lithium@example.com", "not an address", "t", "b", None).is_err());
        // With a poster: inline, next to the logo.
        let with = message(
            "lithium@example.com",
            "a@example.com",
            "t",
            "b",
            Some(&[1, 2, 3]),
        )
        .unwrap();
        let raw = String::from_utf8(with.formatted()).unwrap();
        assert!(raw.contains("Content-ID: <picture>"));
        assert!(raw.contains("cid:picture"));
    }

    #[test]
    fn headers_carry_utf8_as_encoded_words() {
        assert_eq!(header_text("Dune"), "Dune");
        // "🍿 Amélie", control characters dropped.
        assert_eq!(header_text("🍿 Amélie\n"), "=?UTF-8?B?8J+NvyBBbcOpbGll?=");
    }
}
