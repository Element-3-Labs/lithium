//! Reaching indexers that need more than an API key: HTTP Basic auth, a cookie, and anti-bot
//! challenges passed by a FlareSolverr-compatible solver the owner runs.
//!
//! Credentials only ever go to the indexer's own host. Clearance from the solver is kept per host.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use anyhow::{Context, Result, anyhow};
use reqwest::header::{COOKIE, HeaderMap, LOCATION, RETRY_AFTER, SERVER, USER_AGENT};
use reqwest::{StatusCode, Url};
use serde::Deserialize;
use sqlx::SqlitePool;

use crate::metadata::setting;

pub const SETTING_SOLVER: &str = "indexer_solver_url";
/// How long a solved challenge's cookies are reused.
const CLEARANCE_TTL: Duration = Duration::from_secs(30 * 60);
const SOLVER_TIMEOUT: Duration = Duration::from_secs(70);

/// An indexer's credentials.
#[derive(Debug, Clone, Default, sqlx::FromRow)]
pub struct Auth {
    pub url: String,
    pub api_key: Option<String>,
    pub username: Option<String>,
    pub password: Option<String>,
    pub cookie: Option<String>,
}

impl Auth {
    pub async fn load(db: &SqlitePool, indexer_id: i64) -> Result<Option<Self>> {
        Ok(sqlx::query_as(
            "SELECT url, api_key, username, password, cookie FROM indexers WHERE id = ?",
        )
        .bind(indexer_id)
        .fetch_optional(db)
        .await?)
    }

    /// Whether `url` is on this indexer's host (scheme, host and port).
    pub fn same_host(&self, url: &Url) -> bool {
        Url::parse(&self.url).is_ok_and(|own| {
            own.scheme() == url.scheme()
                && own.host_str() == url.host_str()
                && own.port_or_known_default() == url.port_or_known_default()
        })
    }
}

/// Cookies and the browser identity they were issued to, from a solved challenge.
#[derive(Debug, Clone)]
struct Clearance {
    cookies: String,
    user_agent: String,
}

static CLEARANCES: LazyLock<Mutex<HashMap<String, (Instant, Clearance)>>> =
    LazyLock::new(Default::default);

fn host_key(url: &Url) -> String {
    format!(
        "{}://{}:{}",
        url.scheme(),
        url.host_str().unwrap_or_default(),
        url.port_or_known_default().unwrap_or_default()
    )
}

fn clearance(url: &Url) -> Option<Clearance> {
    let mut cache = CLEARANCES.lock().expect("clearances");
    let key = host_key(url);
    match cache.get(&key) {
        Some((at, c)) if at.elapsed() < CLEARANCE_TTL => Some(c.clone()),
        Some(_) => {
            cache.remove(&key);
            None
        }
        None => None,
    }
}

/// The solver URL, when the owner set one.
pub async fn solver(db: &SqlitePool) -> Result<Option<String>> {
    setting(db, SETTING_SOLVER).await
}

/// A response, read whole.
#[derive(Debug)]
pub struct Fetched {
    pub status: StatusCode,
    /// A redirect's target.
    pub location: Option<String>,
    /// `Retry-After`, in seconds, when given as a number.
    pub retry_after: Option<u64>,
    /// `Set-Cookie` values (a site's sign-in).
    pub set_cookies: Vec<String>,
    pub body: axum::body::Bytes,
}

/// A request beyond a plain GET: a site's sign-in form, or its session cookies.
#[derive(Debug, Clone)]
pub struct Outgoing {
    pub method: reqwest::Method,
    pub url: Url,
    /// Sent as `application/x-www-form-urlencoded`.
    pub form: Option<Vec<(String, String)>>,
    /// Extra cookies (a site's session), sent along with any credentials and clearance.
    pub cookie: Option<String>,
}

/// Whether a response is an anti-bot challenge page rather than the content.
pub fn is_challenge(status: StatusCode, headers: &HeaderMap, body: &[u8]) -> bool {
    if !matches!(status.as_u16(), 403 | 429 | 503) {
        return false;
    }
    if headers
        .get("cf-mitigated")
        .is_some_and(|v| v.as_bytes().eq_ignore_ascii_case(b"challenge"))
    {
        return true;
    }
    let cloudflare = headers
        .get(SERVER)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|s| s.to_ascii_lowercase().contains("cloudflare"));
    let text = String::from_utf8_lossy(&body[..body.len().min(64 * 1024)]);
    (cloudflare && text.contains("Just a moment"))
        || text.contains("challenge-platform")
        || text.contains("cf-chl-")
}

/// GETs `url`, adding the indexer's credentials when it's on the indexer's host and any clearance
/// for that host. A challenge is passed with the solver, then the request is retried once.
pub async fn get(
    client: &reqwest::Client,
    auth: Option<&Auth>,
    solver: Option<&str>,
    url: Url,
    timeout: Duration,
) -> Result<Fetched> {
    let outgoing = Outgoing {
        method: reqwest::Method::GET,
        url,
        form: None,
        cookie: None,
    };
    send(client, auth, solver, outgoing, timeout).await
}

/// Sends `outgoing` as [`get`] does.
pub async fn send(
    client: &reqwest::Client,
    auth: Option<&Auth>,
    solver: Option<&str>,
    outgoing: Outgoing,
    timeout: Duration,
) -> Result<Fetched> {
    let url = outgoing.url;
    for attempt in 0..2 {
        let mut request = client
            .request(outgoing.method.clone(), url.clone())
            .timeout(timeout);
        if let Some(form) = &outgoing.form {
            request = request.form(form);
        }
        let mut cookies: Vec<String> = outgoing.cookie.iter().cloned().collect();
        if let Some(auth) = auth.filter(|a| a.same_host(&url)) {
            if let Some(user) = auth.username.as_deref() {
                request = request.basic_auth(user, auth.password.as_deref());
            }
            cookies.extend(auth.cookie.clone());
        }
        if let Some(clearance) = clearance(&url) {
            cookies.push(clearance.cookies);
            request = request.header(USER_AGENT, clearance.user_agent);
        }
        if !cookies.is_empty() {
            request = request.header(COOKIE, cookies.join("; "));
        }
        let response = request.send().await.context("cannot reach the site")?;
        let status = response.status();
        let headers = response.headers().clone();
        let body = response.bytes().await.context("no response body")?;
        if !is_challenge(status, &headers, &body) {
            return Ok(Fetched {
                status,
                location: headers
                    .get(LOCATION)
                    .and_then(|l| l.to_str().ok())
                    .map(str::to_owned),
                retry_after: headers
                    .get(RETRY_AFTER)
                    .and_then(|v| v.to_str().ok())
                    .and_then(|v| v.trim().parse().ok()),
                set_cookies: headers
                    .get_all(reqwest::header::SET_COOKIE)
                    .iter()
                    .filter_map(|v| v.to_str().ok())
                    .map(str::to_owned)
                    .collect(),
                body,
            });
        }
        if attempt == 1 {
            break;
        }
        let Some(solver) = solver else {
            return Err(super::budget::Challenged(
                "the site asks for an anti-bot check: set a challenge solver in Settings → Indexers",
            )
            .into());
        };
        solve(solver, &url).await?;
    }
    Err(super::budget::Challenged("the site's anti-bot check couldn't be passed").into())
}

#[derive(Deserialize)]
struct SolverAnswer {
    status: String,
    #[serde(default)]
    message: String,
    solution: Option<Solution>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Solution {
    #[serde(default)]
    cookies: Vec<SolvedCookie>,
    user_agent: String,
}

#[derive(Deserialize)]
struct SolvedCookie {
    name: String,
    value: String,
}

/// Asks the solver (FlareSolverr v1 API) to pass the challenge at `url`, and keeps its clearance.
async fn solve(solver: &str, url: &Url) -> Result<()> {
    let endpoint = format!(
        "{}/v1",
        solver.trim_end_matches('/').trim_end_matches("/v1")
    );
    let answer: SolverAnswer = reqwest::Client::new()
        .post(&endpoint)
        .timeout(SOLVER_TIMEOUT)
        .json(
            &serde_json::json!({ "cmd": "request.get", "url": url.as_str(), "maxTimeout": 60000 }),
        )
        .send()
        .await
        .context("cannot reach the challenge solver")?
        .json()
        .await
        .context("the challenge solver gave an unexpected answer")?;
    let solution = answer
        .solution
        .filter(|_| answer.status == "ok")
        .ok_or_else(|| anyhow!("the challenge solver failed: {}", answer.message))?;
    let cookies = solution
        .cookies
        .iter()
        .map(|c| format!("{}={}", c.name, c.value))
        .collect::<Vec<_>>()
        .join("; ");
    CLEARANCES.lock().expect("clearances").insert(
        host_key(url),
        (
            Instant::now(),
            Clearance {
                cookies,
                user_agent: solution.user_agent,
            },
        ),
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn challenges_are_told_from_content() {
        let mut cf = HeaderMap::new();
        cf.insert(SERVER, "cloudflare".parse().unwrap());
        let page = b"<html><title>Just a moment...</title></html>";
        assert!(is_challenge(StatusCode::FORBIDDEN, &cf, page));
        assert!(is_challenge(
            StatusCode::SERVICE_UNAVAILABLE,
            &HeaderMap::new(),
            b"<script src=\"/cdn-cgi/challenge-platform/h/b\"></script>"
        ));
        let mut mitigated = HeaderMap::new();
        mitigated.insert("cf-mitigated", "challenge".parse().unwrap());
        assert!(is_challenge(StatusCode::FORBIDDEN, &mitigated, b""));
        // A plain refusal or a normal page is not a challenge.
        assert!(!is_challenge(StatusCode::FORBIDDEN, &cf, b"bad api key"));
        assert!(!is_challenge(StatusCode::OK, &cf, page));
    }

    #[test]
    fn credentials_stay_on_their_host() {
        let auth = Auth {
            url: "https://tracker.example/api".into(),
            ..Auth::default()
        };
        assert!(auth.same_host(&Url::parse("https://tracker.example/dl/1.torrent").unwrap()));
        assert!(auth.same_host(&Url::parse("https://tracker.example:443/x").unwrap()));
        assert!(!auth.same_host(&Url::parse("http://tracker.example/x").unwrap()));
        assert!(!auth.same_host(&Url::parse("https://cdn.example/x").unwrap()));
        assert!(!auth.same_host(&Url::parse("https://tracker.example:8443/x").unwrap()));
        assert!(!auth.same_host(&Url::parse("https://tracker.example.evil/x").unwrap()));
    }
}
