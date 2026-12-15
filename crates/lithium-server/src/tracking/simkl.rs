//! Simkl: a PIN the person approves at simkl.com/pin, then a token that doesn't expire, and the
//! `/sync` API (the same shapes as Trakt's). Its anime list isn't read.

use anyhow::{Context, Result, bail};
use reqwest::RequestBuilder;
use serde_json::{Value, json};

use super::{DeviceCode, Ids, Outgoing, Ref, Remote, grouped, iso};
use crate::metadata::Http;

/// The server's Simkl app, which an admin enters: without it, Simkl can't be linked.
pub const SETTING_ID: &str = "simkl_client_id";

fn request(http: &Http, method: reqwest::Method, path: &str, id: &str) -> RequestBuilder {
    let base = http.urls.simkl_api.trim_end_matches('/');
    http.client
        .request(method, format!("{base}{path}"))
        .query(&[
            ("client_id", id),
            ("app-name", "lithium"),
            ("app-version", crate::VERSION),
        ])
        .header("simkl-api-key", id)
}

async fn checked(response: reqwest::Response) -> Result<Value> {
    let status = response.status();
    if !status.is_success() {
        bail!("Simkl answered {status}");
    }
    Ok(response.json().await.unwrap_or(Value::Null))
}

pub async fn device(http: &Http, id: &str) -> Result<DeviceCode> {
    let body = checked(
        request(http, reqwest::Method::GET, "/oauth/pin", id)
            .send()
            .await?,
    )
    .await?;
    Ok(DeviceCode {
        device_code: body["device_code"].as_str().unwrap_or_default().into(),
        user_code: body["user_code"].as_str().context("no user code")?.into(),
        url: body["verification_url"]
            .as_str()
            .unwrap_or("https://simkl.com/pin/")
            .into(),
        interval: body["interval"].as_i64().unwrap_or(5),
        expires_in: body["expires_in"].as_i64().unwrap_or(900),
    })
}

/// The token once the person approved `user_code`; `None` while they haven't yet.
pub async fn approved(http: &Http, id: &str, user_code: &str) -> Result<Option<String>> {
    let code = percent_encoding::utf8_percent_encode(user_code, percent_encoding::NON_ALPHANUMERIC);
    let path = format!("/oauth/pin/{code}");
    let body = checked(
        request(http, reqwest::Method::GET, &path, id)
            .send()
            .await?,
    )
    .await?;
    Ok(body["access_token"]
        .as_str()
        .filter(|t| !t.is_empty())
        .map(str::to_owned))
}

/// The person's Simkl name.
pub async fn username(http: &Http, id: &str, token: &str) -> Result<String> {
    let body = checked(
        request(http, reqwest::Method::POST, "/users/settings", id)
            .bearer_auth(token)
            .send()
            .await?,
    )
    .await?;
    Ok(body["user"]["name"]
        .as_str()
        .context("no user name")?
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
    let get = async |path: &str| -> Result<Value> {
        checked(
            request(http, reqwest::Method::GET, path, id)
                .bearer_auth(token)
                .send()
                .await?,
        )
        .await
    };
    let movies = get("/sync/all-items/movies?extended=full").await?;
    let shows = get("/sync/all-items/shows?extended=full&episode_watched_at=yes").await?;
    for (entries, kind) in [(&movies["movies"], "movie"), (&shows["shows"], "show")] {
        for entry in list(entries) {
            let ids = Ids::from_json(&entry[kind]);
            let whole = if kind == "movie" {
                Ref::Movie(ids.clone())
            } else {
                Ref::Show(ids.clone())
            };
            match entry["status"].as_str() {
                Some("plantowatch") => remote
                    .watchlist
                    .push((whole.clone(), at(&entry["added_to_watchlist_at"]))),
                Some("completed") if kind == "movie" => remote
                    .watched
                    .push((whole.clone(), at(&entry["last_watched_at"]))),
                _ => {}
            }
            if let Some(rating) = entry["user_rating"].as_f64() {
                remote
                    .ratings
                    .push((whole, rating, at(&entry["user_rated_at"])));
            }
            for season in list(&entry["seasons"]) {
                let Some(n) = season["number"].as_i64() else {
                    continue;
                };
                for e in list(&season["episodes"]) {
                    let Some(e_n) = e["number"].as_i64() else {
                        continue;
                    };
                    remote
                        .watched
                        .push((Ref::Episode(ids.clone(), n, e_n), at(&e["watched_at"])));
                }
            }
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
        let body = grouped(
            out.watchlist
                .iter()
                .map(|r| (r, json!({ "to": "plantowatch" }))),
        );
        post(http, id, token, "/sync/add-to-list", body).await?;
    }
    Ok(())
}
