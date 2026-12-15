//! Trakt: a device code the person approves at trakt.tv/activate, then OAuth tokens (refreshed
//! before they expire, every three months), and the `/sync` API.

use anyhow::{Context, Result, bail};
use reqwest::{RequestBuilder, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::{DeviceCode, Ids, Outgoing, Ref, Remote, grouped, iso};
use crate::metadata::Http;

/// The server's Trakt app, which an admin enters: without it, Trakt can't be linked.
pub const SETTING_ID: &str = "trakt_client_id";
pub const SETTING_SECRET: &str = "trakt_client_secret";
const REDIRECT: &str = "urn:ietf:wg:oauth:2.0:oob";

/// A person's tokens.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Session {
    pub access: String,
    pub refresh: String,
    /// Unix time.
    pub expires_at: i64,
}

impl std::fmt::Display for Session {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&serde_json::to_string(self).map_err(|_| std::fmt::Error)?)
    }
}

fn request(http: &Http, method: reqwest::Method, path: &str, id: &str) -> RequestBuilder {
    let base = http.urls.trakt_api.trim_end_matches('/');
    http.client
        .request(method, format!("{base}{path}"))
        .header("trakt-api-version", "2")
        .header("trakt-api-key", id)
}

async fn checked(response: reqwest::Response) -> Result<Value> {
    let status = response.status();
    if !status.is_success() {
        bail!("Trakt answered {status}");
    }
    Ok(response.json().await.unwrap_or(Value::Null))
}

pub async fn device(http: &Http, id: &str) -> Result<DeviceCode> {
    let body = checked(
        request(http, reqwest::Method::POST, "/oauth/device/code", id)
            .json(&json!({ "client_id": id }))
            .send()
            .await?,
    )
    .await?;
    Ok(DeviceCode {
        device_code: body["device_code"]
            .as_str()
            .context("no device code")?
            .into(),
        user_code: body["user_code"].as_str().context("no user code")?.into(),
        url: body["verification_url"]
            .as_str()
            .unwrap_or("https://trakt.tv/activate")
            .into(),
        interval: body["interval"].as_i64().unwrap_or(5),
        expires_in: body["expires_in"].as_i64().unwrap_or(600),
    })
}

fn session(body: &Value) -> Result<Session> {
    Ok(Session {
        access: body["access_token"]
            .as_str()
            .context("no access token")?
            .into(),
        refresh: body["refresh_token"]
            .as_str()
            .context("no refresh token")?
            .into(),
        expires_at: body["created_at"]
            .as_i64()
            .unwrap_or_else(|| chrono::Utc::now().timestamp())
            + body["expires_in"].as_i64().unwrap_or(7_776_000),
    })
}

/// The tokens once the person approved `code`; `None` while they haven't yet.
pub async fn approved(http: &Http, id: &str, secret: &str, code: &str) -> Result<Option<Session>> {
    let response = request(http, reqwest::Method::POST, "/oauth/device/token", id)
        .json(&json!({ "code": code, "client_id": id, "client_secret": secret }))
        .send()
        .await?;
    match response.status() {
        // Pending, or asked too fast.
        StatusCode::BAD_REQUEST | StatusCode::TOO_MANY_REQUESTS => Ok(None),
        StatusCode::GONE => bail!("the code expired: start again"),
        StatusCode::IM_A_TEAPOT => bail!("refused on Trakt"),
        _ => session(&checked(response).await?).map(Some),
    }
}

/// The session, refreshed when it expires within a week (and whether it was).
pub async fn fresh(http: &Http, id: &str, secret: &str, saved: &str) -> Result<(Session, bool)> {
    let current: Session = serde_json::from_str(saved).context("the saved sign-in is damaged")?;
    if current.expires_at - chrono::Utc::now().timestamp() > 7 * 86_400 {
        return Ok((current, false));
    }
    let body = checked(
        request(http, reqwest::Method::POST, "/oauth/token", id)
            .json(&json!({
                "refresh_token": current.refresh, "client_id": id, "client_secret": secret,
                "redirect_uri": REDIRECT, "grant_type": "refresh_token",
            }))
            .send()
            .await?,
    )
    .await
    .context("Trakt refused to renew the sign-in: link it again")?;
    Ok((session(&body)?, true))
}

async fn get(http: &Http, id: &str, token: &str, path: &str) -> Result<Value> {
    checked(
        request(http, reqwest::Method::GET, path, id)
            .bearer_auth(token)
            .send()
            .await?,
    )
    .await
}

/// The person's Trakt username.
pub async fn username(http: &Http, id: &str, token: &str) -> Result<String> {
    let body = get(http, id, token, "/users/settings").await?;
    Ok(body["user"]["username"]
        .as_str()
        .context("no username")?
        .into())
}

fn list(value: &Value) -> &[Value] {
    value.as_array().map_or(&[], Vec::as_slice)
}

fn at(value: &Value) -> Option<String> {
    value.as_str().and_then(iso)
}

pub async fn pull(http: &Http, id: &str, token: &str) -> Result<Remote> {
    let mut remote = Remote::default();
    for m in list(&get(http, id, token, "/sync/watched/movies").await?) {
        remote.watched.push((
            Ref::Movie(Ids::from_json(&m["movie"])),
            at(&m["last_watched_at"]),
        ));
    }
    for s in list(&get(http, id, token, "/sync/watched/shows").await?) {
        let show = Ids::from_json(&s["show"]);
        for season in list(&s["seasons"]) {
            let Some(n) = season["number"].as_i64() else {
                continue;
            };
            for e in list(&season["episodes"]) {
                let Some(e_n) = e["number"].as_i64() else {
                    continue;
                };
                remote.watched.push((
                    Ref::Episode(show.clone(), n, e_n),
                    at(&e["last_watched_at"]),
                ));
            }
        }
    }
    for (path, kind) in [
        ("/sync/ratings/movies", "movie"),
        ("/sync/ratings/shows", "show"),
    ] {
        for r in list(&get(http, id, token, path).await?) {
            let (Some(rating), ids) = (r["rating"].as_f64(), Ids::from_json(&r[kind])) else {
                continue;
            };
            let r_ref = if kind == "movie" {
                Ref::Movie(ids)
            } else {
                Ref::Show(ids)
            };
            remote.ratings.push((r_ref, rating, at(&r["rated_at"])));
        }
    }
    for (path, kind) in [
        ("/sync/watchlist/movies", "movie"),
        ("/sync/watchlist/shows", "show"),
    ] {
        for w in list(&get(http, id, token, path).await?) {
            let ids = Ids::from_json(&w[kind]);
            let w_ref = if kind == "movie" {
                Ref::Movie(ids)
            } else {
                Ref::Show(ids)
            };
            remote.watchlist.push((w_ref, at(&w["listed_at"])));
        }
    }
    Ok(remote)
}

async fn post(http: &Http, id: &str, token: &str, path: &str, body: Value) -> Result<()> {
    checked(
        request(http, reqwest::Method::POST, path, id)
            .bearer_auth(token)
            .json(&body)
            .send()
            .await?,
    )
    .await
    .with_context(|| format!("sending to {path}"))?;
    Ok(())
}

pub async fn push(http: &Http, id: &str, token: &str, out: &Outgoing) -> Result<()> {
    if !out.history.is_empty() {
        let body = grouped(
            out.history
                .iter()
                .map(|(r, at)| (r, json!({ "watched_at": at }))),
        );
        post(http, id, token, "/sync/history", body).await?;
    }
    if !out.ratings.is_empty() {
        let body = grouped(
            out.ratings
                .iter()
                .map(|(r, rating)| (r, json!({ "rating": *rating as i64 }))),
        );
        post(http, id, token, "/sync/ratings", body).await?;
    }
    if !out.watchlist.is_empty() {
        let body = grouped(out.watchlist.iter().map(|r| (r, json!({}))));
        post(http, id, token, "/sync/watchlist", body).await?;
    }
    Ok(())
}
