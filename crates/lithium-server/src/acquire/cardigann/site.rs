//! A site added from a definition: its searches, sign-in and download links.
//!
//! Requests go only to the site's own link (and the download links its pages name), through the
//! indexer access layer: the challenge solver, timeouts and 429 handling are the feeds' own.

use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

use anyhow::{Context as _, Result, anyhow, bail};
use dom_query::Document;
use reqwest::{Method, Url};
use serde_json::Value as Json;

use super::definition::{Definition, ErrorBlock, Field, SelectorBlock};
use super::filters;
use super::select::{self, JsonRow};
use super::template::{self, Context, Value};
use crate::acquire::access::{self, Fetched, Outgoing};
use crate::acquire::indexer::{Caps, Release, TIMEOUT};
use crate::acquire::release;

/// Bodies larger than this fail the search: definitions and sites are untrusted.
const MAX_BODY: usize = 8 * 1024 * 1024;

/// Requests to sites don't follow redirects on their own: sign-ins set cookies on them.
static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0")
        .build()
        .expect("HTTP client")
});

/// Session cookies from each site's sign-in, by indexer id. Kept in memory: a restart signs in again.
static SESSIONS: LazyLock<Mutex<HashMap<i64, BTreeMap<String, String>>>> =
    LazyLock::new(Default::default);

/// Each site's turn, by indexer id: its requests go one at a time, and the next waits until then.
static TURNS: LazyLock<Mutex<HashMap<i64, Arc<tokio::sync::Mutex<tokio::time::Instant>>>>> =
    LazyLock::new(Default::default);

/// Between two requests to a site whose definition asks for no delay.
const DEFAULT_DELAY: f64 = 1.0;
/// A definition can't hold its site back longer than this between two requests.
const MAX_DELAY: f64 = 60.0;

/// A site, ready to search.
pub struct Site {
    pub indexer_id: i64,
    pub name: String,
    pub def: Definition,
    /// The definition's settings with the admin's values (and defaults), plus `sitelink`.
    pub config: HashMap<String, Value>,
    pub base: Url,
}

/// Whether a setting holds a secret (write-only through the API).
pub fn is_secret(kind: &str, name: &str) -> bool {
    kind == "password"
        || name == "cookie"
        || name.contains("apikey")
        || name.contains("passkey")
        || name == "password"
}

impl Site {
    /// `settings`: the admin's values by setting name (strings, or booleans for checkboxes).
    pub fn new(
        indexer_id: i64,
        name: &str,
        def: Definition,
        settings: &serde_json::Map<String, Json>,
    ) -> Result<Self> {
        let mut config = HashMap::new();
        for s in &def.settings {
            if s.kind.starts_with("info") {
                continue;
            }
            let stored = settings.get(&s.name);
            let value = if s.kind == "checkbox" {
                Value::Bool(match stored {
                    Some(Json::Bool(b)) => *b,
                    Some(Json::String(v)) => v == "true",
                    _ => s.default.as_deref() == Some("true"),
                })
            } else {
                Value::Str(match stored {
                    Some(Json::String(v)) => v.clone(),
                    Some(Json::Number(n)) => n.to_string(),
                    _ => s.default.clone().unwrap_or_default(),
                })
            };
            config.insert(s.name.clone(), value);
        }
        let link = settings
            .get("sitelink")
            .and_then(Json::as_str)
            .filter(|l| !l.trim().is_empty())
            .unwrap_or_else(|| def.links.first().map_or("", String::as_str));
        let link = if link.ends_with('/') {
            link.to_owned()
        } else {
            format!("{link}/")
        };
        let base = Url::parse(&link).context("the site link is invalid")?;
        config.insert("sitelink".into(), Value::Str(link));
        Ok(Self {
            indexer_id,
            name: name.to_owned(),
            def,
            config,
            base,
        })
    }

    /// The search types the site supports, as feed capabilities.
    pub fn caps(&self) -> Caps {
        let mode = |name: &str| self.def.caps.modes.get(name).cloned().unwrap_or_default();
        Caps {
            search: mode("search"),
            movie: mode("movie-search"),
            tv: mode("tv-search"),
            audio: mode("music-search"),
        }
    }

    fn context(&self) -> Context {
        Context {
            config: self.config.clone(),
            ..Default::default()
        }
    }

    fn session_cookie(&self) -> Option<String> {
        let mut cookies = SESSIONS
            .lock()
            .expect("sessions")
            .get(&self.indexer_id)
            .cloned()
            .unwrap_or_default();
        if self.def.login.as_ref().and_then(|l| l.method.as_deref()) == Some("cookie")
            && let Some(Value::Str(cookie)) = self.config.get("cookie")
        {
            merge_cookie_header(&mut cookies, cookie);
        }
        (!cookies.is_empty()).then(|| {
            cookies
                .iter()
                .map(|(k, v)| format!("{k}={v}"))
                .collect::<Vec<_>>()
                .join("; ")
        })
    }

    /// The credentials a download link on this site's host is fetched with.
    pub fn auth(&self) -> access::Auth {
        access::Auth {
            url: self.base.to_string(),
            cookie: self.session_cookie(),
            ..Default::default()
        }
    }

    fn own_host(&self, url: &Url) -> bool {
        self.auth().same_host(url)
            || self
                .def
                .links
                .iter()
                .any(|l| Url::parse(l).is_ok_and(|l| l.host_str() == url.host_str()))
    }

    /// Sends a request with the session's cookies (on the site's hosts only), following up to five
    /// redirects and keeping the cookies they set.
    async fn fetch(
        &self,
        solver: Option<&str>,
        method: Method,
        url: Url,
        form: Option<Vec<(String, String)>>,
    ) -> Result<(Url, Fetched)> {
        let mut url = url;
        let mut method = method;
        let mut form = form;
        // One request at a time to this site, `requestDelay` apart: held until the answer is in.
        let turn = TURNS
            .lock()
            .expect("turns")
            .entry(self.indexer_id)
            .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(tokio::time::Instant::now())))
            .clone();
        let delay = Duration::from_secs_f64(
            self.def
                .request_delay
                .filter(|d| d.is_finite() && *d >= 0.0)
                .unwrap_or(DEFAULT_DELAY)
                .min(MAX_DELAY),
        );
        for _ in 0..6 {
            let mut next = turn.lock().await;
            tokio::time::sleep_until(*next).await;
            let cookie = self.own_host(&url).then(|| self.session_cookie()).flatten();
            let outgoing = Outgoing {
                method: method.clone(),
                url: url.clone(),
                form: form.clone(),
                cookie,
            };
            let fetched = access::send(&CLIENT, None, solver, outgoing, TIMEOUT).await;
            *next = tokio::time::Instant::now() + delay;
            drop(next);
            let fetched = fetched?;
            if self.own_host(&url) && !fetched.set_cookies.is_empty() {
                let mut sessions = SESSIONS.lock().expect("sessions");
                let jar = sessions.entry(self.indexer_id).or_default();
                for set in &fetched.set_cookies {
                    merge_cookie_header(jar, set.split(';').next().unwrap_or_default());
                }
            }
            if fetched.body.len() > MAX_BODY {
                bail!("the site's answer is too large");
            }
            match (&fetched.location, fetched.status.is_redirection()) {
                (Some(next), true) if !next.starts_with("magnet:") => {
                    url = url
                        .join(next)
                        .context("the site redirected to an invalid link")?;
                    method = Method::GET;
                    form = None;
                }
                _ => return Ok((url, fetched)),
            }
        }
        bail!("the site redirected too many times")
    }

    fn page(&self, fetched: &Fetched) -> String {
        select::page(&fetched.body, self.def.encoding.as_deref())
    }

    fn status_error(fetched: &Fetched) -> Result<()> {
        let status = fetched.status;
        if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
            return Err(crate::acquire::budget::RateLimited {
                retry_after: fetched.retry_after,
            }
            .into());
        }
        if !status.is_success() {
            bail!("the site answered {status}");
        }
        Ok(())
    }

    fn needs_login(&self) -> bool {
        self.def
            .login
            .as_ref()
            .is_some_and(|l| l.method.as_deref() != Some("cookie"))
    }

    fn signed_in(&self) -> bool {
        SESSIONS
            .lock()
            .expect("sessions")
            .get(&self.indexer_id)
            .is_some_and(|c| !c.is_empty())
    }

    /// Forgets the session (a new sign-in on the next search).
    pub fn sign_out(indexer_id: i64) {
        SESSIONS.lock().expect("sessions").remove(&indexer_id);
    }

    /// Signs in as the definition says, then checks with its test page.
    pub async fn login(&self, solver: Option<&str>) -> Result<()> {
        let Some(login) = &self.def.login else {
            return Ok(());
        };
        Self::sign_out(self.indexer_id);
        let ctx = self.context();
        let inputs = login
            .inputs
            .iter()
            .map(|(k, v)| Ok((k.clone(), template::render(v, &ctx)?)))
            .collect::<Result<Vec<_>>>()?;
        let path = |p: &Option<String>| -> Result<Url> {
            let p = template::render(p.as_deref().unwrap_or(""), &ctx)?;
            self.base.join(&p).context("invalid sign-in path")
        };
        let answer = match login.method.as_deref().unwrap_or("form") {
            "cookie" => None,
            "get" => {
                let mut url = path(&login.path)?;
                url.query_pairs_mut().extend_pairs(&inputs);
                Some(self.fetch(solver, Method::GET, url, None).await?)
            }
            "post" => Some(
                self.fetch(
                    solver,
                    Method::POST,
                    path(&login.submitpath.clone().or(login.path.clone()))?,
                    Some(inputs),
                )
                .await?,
            ),
            _ => {
                let (page_url, fetched) = self
                    .fetch(solver, Method::GET, path(&login.path)?, None)
                    .await?;
                Self::status_error(&fetched)?;
                let html = self.page(&fetched);
                let (action, method, mut fields) = {
                    let doc = Document::from(html);
                    let selector = select::css(login.form.as_deref().unwrap_or("form"));
                    let form = doc
                        .try_select(&selector)
                        .filter(|f| f.exists())
                        .ok_or_else(|| anyhow!("the sign-in form wasn't found"))?
                        .first();
                    let mut fields: Vec<(String, String)> = Vec::new();
                    for input in form
                        .select("input[name], select[name], textarea[name]")
                        .iter()
                    {
                        let name = input
                            .attr("name")
                            .map(|n| n.to_string())
                            .unwrap_or_default();
                        let kind = input
                            .attr("type")
                            .map(|t| t.to_lowercase())
                            .unwrap_or_default();
                        if matches!(kind.as_str(), "checkbox" | "radio")
                            && !input.has_attr("checked")
                        {
                            continue;
                        }
                        if kind == "submit" {
                            continue;
                        }
                        let value = input
                            .attr("value")
                            .map(|v| v.to_string())
                            .unwrap_or_default();
                        fields.push((name, value));
                    }
                    let action = login
                        .submitpath
                        .clone()
                        .or_else(|| form.attr("action").map(|a| a.to_string()))
                        .unwrap_or_default();
                    let method = form
                        .attr("method")
                        .map(|m| m.to_lowercase())
                        .unwrap_or_else(|| "post".into());
                    (action, method, fields)
                };
                for (k, v) in inputs {
                    match fields.iter_mut().find(|(name, _)| *name == k) {
                        Some(field) => field.1 = v,
                        None => fields.push((k, v)),
                    }
                }
                let action = template::render(&action, &ctx)?;
                let target = page_url
                    .join(&action)
                    .context("invalid sign-in form action")?;
                if method == "get" {
                    let mut url = target;
                    url.query_pairs_mut().extend_pairs(&fields);
                    Some(self.fetch(solver, Method::GET, url, None).await?)
                } else {
                    Some(
                        self.fetch(solver, Method::POST, target, Some(fields))
                            .await?,
                    )
                }
            }
        };
        if let Some((_, fetched)) = &answer {
            let html = self.page(fetched);
            if let Some(message) = page_error(&html, &login.error) {
                Self::sign_out(self.indexer_id);
                bail!("the site refused the sign-in: {message}");
            }
        }
        if let Some(test) = &login.test {
            let url = path(&test.path)?;
            let (_, fetched) = self.fetch(solver, Method::GET, url, None).await?;
            Self::status_error(&fetched)?;
            if let Some(selector) = &test.selector {
                let doc = Document::from(self.page(&fetched));
                if !doc
                    .try_select(&select::css(selector))
                    .is_some_and(|s| s.exists())
                {
                    Self::sign_out(self.indexer_id);
                    bail!("the sign-in didn't work: check the username and password");
                }
            }
        }
        Ok(())
    }

    /// Searches with Torznab-style parameters (see [`crate::acquire::indexer::params`]). No
    /// keywords: the site's latest releases.
    pub async fn search(
        &self,
        solver: Option<&str>,
        params: &[(String, String)],
    ) -> Result<Vec<Release>> {
        if self.needs_login() && !self.signed_in() {
            self.login(solver).await?;
        }
        match self.search_once(solver, params).await {
            Err(e) if self.needs_login() && e.downcast_ref::<SignedOut>().is_some() => {
                self.login(solver).await?;
                self.search_once(solver, params).await
            }
            other => other,
        }
    }

    fn query_context(&self, params: &[(String, String)]) -> Result<Context> {
        let get = |k: &str| {
            params
                .iter()
                .find(|(key, _)| key == k)
                .map(|(_, v)| v.clone())
        };
        let mut ctx = self.context();
        let mut keywords = get("q").unwrap_or_default();
        let season = get("season");
        let ep = get("ep");
        if let Some(season) = season.as_deref().and_then(|s| s.parse::<i64>().ok()) {
            keywords = match ep.as_deref().and_then(|e| e.parse::<i64>().ok()) {
                Some(e) => format!("{keywords} S{season:02}E{e:02}"),
                None => format!("{keywords} S{season:02}"),
            }
            .trim()
            .to_owned();
        }
        let mut filtered = keywords.clone();
        for f in &self.def.search.keywordsfilters {
            filtered = filters::apply(&f.name, &f.args, &filtered, &ctx)?;
        }
        let standard: Vec<i64> = get("cat")
            .unwrap_or_default()
            .split(',')
            .filter_map(|c| c.trim().parse().ok())
            .collect();
        ctx.categories = self.def.site_categories(&standard);
        let imdb = get("imdbid").map(|i| format!("tt{}", i.trim_start_matches("tt")));
        let query = [
            ("Keywords", Some(filtered.clone())),
            ("Q", Some(filtered.clone())),
            ("Type", get("t")),
            ("Season", season),
            ("Ep", ep),
            ("IMDBID", imdb.clone()),
            (
                "IMDBIDShort",
                imdb.map(|i| i.trim_start_matches("tt").to_owned()),
            ),
            ("TMDBID", get("tmdbid")),
            ("TVDBID", get("tvdbid")),
            ("Artist", get("artist")),
            ("Album", get("album")),
        ];
        ctx.query = query
            .into_iter()
            .filter_map(|(k, v)| Some((k.to_owned(), v?)))
            .collect();
        ctx.keywords = filtered;
        Ok(ctx)
    }

    async fn search_once(
        &self,
        solver: Option<&str>,
        params: &[(String, String)],
    ) -> Result<Vec<Release>> {
        let ctx = self.query_context(params)?;
        let wanted: Vec<String> = ctx.categories.clone();
        let mut releases = Vec::new();
        for path in self.def.paths() {
            if !path.categories.is_empty()
                && !wanted.is_empty()
                && !path.categories.iter().any(|c| wanted.contains(c))
            {
                continue;
            }
            let mut inputs: Vec<(String, String)> = Vec::new();
            if path.inheritinputs {
                inputs.extend(self.def.search.inputs.iter().cloned());
            }
            for (k, v) in &path.inputs {
                inputs.retain(|(key, _)| key != k);
                inputs.push((k.clone(), v.clone()));
            }
            let mut rendered = Vec::new();
            let mut raw = String::new();
            for (k, v) in inputs {
                let v = template::render(&v, &ctx)?;
                if k == "$raw" {
                    raw.push_str(&v);
                } else {
                    rendered.push((k, v));
                }
            }
            let mut url = self
                .base
                .join(&template::render(&path.path, &ctx)?)
                .context("invalid search path")?;
            let post = path
                .method
                .as_deref()
                .is_some_and(|m| m.eq_ignore_ascii_case("post"));
            if !post {
                url.query_pairs_mut().extend_pairs(&rendered);
            }
            if !raw.is_empty() {
                let query = format!(
                    "{}{}",
                    url.query().unwrap_or(""),
                    if url.query().is_some_and(|q| !q.is_empty()) {
                        raw.clone()
                    } else {
                        raw.trim_start_matches('&').to_owned()
                    }
                );
                url.set_query(Some(&query));
            }
            let (_, fetched) = self
                .fetch(
                    solver,
                    if post { Method::POST } else { Method::GET },
                    url,
                    post.then_some(rendered),
                )
                .await?;
            Self::status_error(&fetched)?;
            let body = self.page(&fetched);
            releases.extend(self.rows(&body, &ctx)?);
        }
        if self
            .def
            .search
            .rows
            .filters
            .iter()
            .any(|f| f.name == "andmatch")
            && !ctx.keywords.is_empty()
        {
            let words: Vec<String> = ctx
                .keywords
                .to_lowercase()
                .split_whitespace()
                .map(str::to_owned)
                .collect();
            releases.retain(|r| {
                let title = r.title.to_lowercase();
                words.iter().all(|w| title.contains(w.as_str()))
            });
        }
        Ok(releases)
    }

    /// Reads the results page into releases.
    fn rows(&self, body: &str, ctx: &Context) -> Result<Vec<Release>> {
        let rows_selector = template::render(&self.def.search.rows.selector, ctx)?;
        let mut out = Vec::new();
        if self.def.response_kind() == "json" {
            let root: Json = serde_json::from_str(body).map_err(|_| self.not_results(body))?;
            let path = select::json_path(&rows_selector)?;
            let rows = &self.def.search.rows;
            let found = select::json_rows(&root, &path, rows.attribute.as_deref(), rows.multiple);
            for row in found {
                if let Some(r) =
                    self.release(ctx, |field, ctx| self.json_field(field, &row, &root, ctx))?
                {
                    out.push(r);
                }
            }
            return Ok(out);
        }
        let doc = if self.def.response_kind() == "xml" {
            select::xml(body).map_err(|_| self.not_results(body))?
        } else {
            Document::from(body)
        };
        if let Some(message) = page_error(body, &self.def.search.error) {
            bail!("the site answered: {message}");
        }
        let matcher = dom_query::Matcher::new(&select::css(&rows_selector))
            .map_err(|_| anyhow!("unsupported rows selector `{rows_selector}`"))?;
        let rows = doc.select_matcher(&matcher);
        if !rows.exists() && self.needs_login() && looks_signed_out(&doc) {
            return Err(SignedOut.into());
        }
        if let Some(remove) = &self.def.search.rows.remove
            && let Some(found) = rows.try_select(&select::css(remove))
        {
            found.remove();
        }
        for row in rows.iter() {
            if let Some(r) = self.release(ctx, |field, ctx| Ok(html_field(field, &row, ctx)))? {
                out.push(r);
            }
        }
        Ok(out)
    }

    fn not_results(&self, body: &str) -> anyhow::Error {
        if self.needs_login() && looks_signed_out(&Document::from(body)) {
            return SignedOut.into();
        }
        anyhow!("the site didn't answer with results")
    }

    fn json_field(
        &self,
        field: &Field,
        row: &JsonRow,
        root: &Json,
        ctx: &Context,
    ) -> Result<Option<String>> {
        if let Some(cases) = &field.case {
            for (selector, value) in cases {
                if selector == "*" || select::json_path(selector)?.value(row, root).is_some() {
                    return Ok(Some(template::render(value, ctx)?));
                }
            }
            return Ok(None);
        }
        match &field.selector {
            Some(selector) => {
                let selector = template::render(selector, ctx)?;
                Ok(select::json_path(&selector)?.value(row, root))
            }
            None => Ok(None),
        }
    }

    /// One row's fields, in order (later ones read earlier ones), into a release.
    fn release(
        &self,
        ctx: &Context,
        mut value_of: impl FnMut(&Field, &Context) -> Result<Option<String>>,
    ) -> Result<Option<Release>> {
        let mut ctx = ctx.clone();
        ctx.result.clear();
        for (name, field) in &self.def.search.fields {
            let value = match &field.text {
                Some(text) => Some(template::render(text, &ctx)?),
                None => value_of(field, &ctx)?,
            };
            let value = match value.filter(|v| !v.is_empty()) {
                Some(v) => v,
                None => match &field.default {
                    Some(default) => template::render(default, &ctx)?,
                    None if name == "title" && !field.optional => return Ok(None),
                    None => String::new(),
                },
            };
            let mut value = value;
            for f in &field.filters {
                value = filters::apply(&f.name, &f.args, &value, &ctx)?;
            }
            ctx.result.insert(name.clone(), value.trim().to_owned());
        }
        Ok(self.to_release(&ctx.result))
    }

    fn link(&self, value: &str) -> Option<String> {
        let value = value.trim();
        if value.is_empty() {
            return None;
        }
        if value.starts_with("magnet:") {
            return Some(value.to_owned());
        }
        self.base.join(value).ok().map(|u| u.to_string())
    }

    fn to_release(&self, fields: &HashMap<String, String>) -> Option<Release> {
        let get = |k: &str| fields.get(k).map(|v| v.trim()).filter(|v| !v.is_empty());
        let title = get("title")?.to_owned();
        let number =
            |k: &str| get(k).and_then(|v| v.replace([',', ' ', '.'], "").parse::<i64>().ok());
        let info_hash = get("infohash").map(str::to_lowercase).or_else(|| {
            get("magnet")
                .and_then(|m| m.split("xt=urn:btih:").nth(1))
                .map(|rest| rest.split('&').next().unwrap_or("").to_lowercase())
        });
        let download = get("magnet")
            .and_then(|m| self.link(m))
            .or_else(|| get("download").and_then(|d| self.link(d)))
            .or_else(|| {
                info_hash.as_ref().map(|h| {
                    format!(
                        "magnet:?xt=urn:btih:{h}&dn={}",
                        filters::form_encode(&title)
                    )
                })
            })?;
        let info_hash = info_hash.or_else(|| {
            download
                .split("xt=urn:btih:")
                .nth(1)
                .map(|rest| rest.split('&').next().unwrap_or("").to_lowercase())
        });
        let details = get("details").and_then(|d| self.link(d));
        let seeders = number("seeders");
        let leechers = number("leechers");
        let published = get("date").and_then(|d| {
            chrono::DateTime::parse_from_rfc3339(d)
                .ok()
                .map(|_| d.to_owned())
                .or_else(|| filters::parse_any(d).map(filters::rfc3339))
        });
        let imdb_id = get("imdbid").and_then(|i| {
            let digits: String = i.chars().filter(char::is_ascii_digit).collect();
            digits
                .parse::<u64>()
                .ok()
                .filter(|n| *n > 0)
                .map(|n| format!("tt{n:07}"))
        });
        Some(Release {
            indexer_id: self.indexer_id,
            indexer: self.name.clone(),
            protocol: "torrent".into(),
            guid: details.clone().unwrap_or_else(|| download.clone()),
            info: release::parse(&title),
            title,
            download: Some(download),
            info_hash: info_hash.filter(|h| !h.is_empty()),
            size: get("size").and_then(filters::parse_size),
            seeders,
            peers: match (seeders, leechers) {
                (Some(s), Some(l)) => Some(s + l),
                (s, l) => s.or(l),
            },
            published,
            priority: 25,
            imdb_id,
            tvdb_id: None,
        })
    }

    /// The magnet or `.torrent` link for a release's download page, when the definition says
    /// the link is on that page; other links as they are.
    pub async fn resolve_download(&self, solver: Option<&str>, link: &str) -> Result<String> {
        let Some(download) = &self.def.download else {
            return Ok(link.to_owned());
        };
        if link.starts_with("magnet:") {
            return Ok(link.to_owned());
        }
        if self.needs_login() && !self.signed_in() {
            self.login(solver).await?;
        }
        let url = Url::parse(link).context("invalid download link")?;
        let (page_url, fetched) = self.fetch(solver, Method::GET, url, None).await?;
        Self::status_error(&fetched)?;
        let html = self.page(&fetched);
        let ctx = self.context();
        let doc = Document::from(html);
        let root = doc.root();
        let scope = dom_query::Selection::from(root);
        let value = |block: &SelectorBlock| -> Result<Option<String>> {
            let Some(mut v) = select::html_value(
                &scope,
                block.selector.as_deref(),
                block.attribute.as_deref(),
                block.remove.as_deref(),
            ) else {
                return Ok(None);
            };
            for f in &block.filters {
                v = filters::apply(&f.name, &f.args, &v, &ctx)?;
            }
            Ok(Some(v).filter(|v| !v.is_empty()))
        };
        for block in &download.selectors {
            if let Some(found) = value(block)? {
                return if found.starts_with("magnet:") {
                    Ok(found)
                } else {
                    Ok(page_url
                        .join(&found)
                        .context("invalid link on the download page")?
                        .to_string())
                };
            }
        }
        if let Some(infohash) = &download.infohash
            && let Some(hash) = value(&infohash.hash)?
        {
            let title = value(&infohash.title)?.unwrap_or_default();
            return Ok(format!(
                "magnet:?xt=urn:btih:{hash}&dn={}",
                filters::form_encode(&title)
            ));
        }
        bail!("the download page has no torrent or magnet link")
    }
}

/// A search answered with the sign-in page: the session ended.
#[derive(Debug, thiserror::Error)]
#[error("the site signed us out")]
struct SignedOut;

fn looks_signed_out(doc: &Document) -> bool {
    doc.select("input[type=password]").exists()
}

fn page_error(html: &str, blocks: &[ErrorBlock]) -> Option<String> {
    if blocks.is_empty() {
        return None;
    }
    let doc = Document::from(html);
    let scope = dom_query::Selection::from(doc.root());
    for block in blocks {
        let Some(found) = select::first(&scope, Some(&block.selector)) else {
            continue;
        };
        let message = match &block.message {
            Some(m) => select::html_value(
                &scope,
                m.selector.as_deref(),
                m.attribute.as_deref(),
                m.remove.as_deref(),
            )
            .or_else(|| m.text.clone()),
            None => None,
        };
        let message = message.unwrap_or_else(|| select::text_of(&found));
        return Some(if message.is_empty() {
            "an error".into()
        } else {
            message.chars().take(200).collect()
        });
    }
    None
}

fn html_field(field: &Field, row: &dom_query::Selection, ctx: &Context) -> Option<String> {
    if let Some(cases) = &field.case {
        for (selector, value) in cases {
            if selector == "*" || select::first(row, Some(selector)).is_some() {
                return template::render(value, ctx).ok();
            }
        }
        return None;
    }
    let selector = field
        .selector
        .as_deref()
        .map(|s| template::render(s, ctx).unwrap_or_else(|_| s.to_owned()));
    select::html_value(
        row,
        selector.as_deref(),
        field.attribute.as_deref(),
        field.remove.as_deref(),
    )
}

fn merge_cookie_header(jar: &mut BTreeMap<String, String>, header: &str) {
    for pair in header.split(';') {
        if let Some((k, v)) = pair.split_once('=') {
            let (k, v) = (k.trim(), v.trim());
            if !k.is_empty() {
                jar.insert(k.to_owned(), v.to_owned());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::acquire::cardigann::definition::Definition;

    const HTML_SITE: &str = include_str!("../../../tests/fixtures/cardigann/html-site.yml");
    const JSON_SITE: &str = include_str!("../../../tests/fixtures/cardigann/json-site.yml");
    const XML_SITE: &str = include_str!("../../../tests/fixtures/cardigann/xml-site.yml");

    fn site(yaml: &str) -> Site {
        Site::new(
            1,
            "Test",
            Definition::parse(yaml).unwrap(),
            &serde_json::Map::new(),
        )
        .unwrap()
    }

    fn params(q: &str) -> Vec<(String, String)> {
        vec![
            ("t".into(), "search".into()),
            ("q".into(), q.into()),
            ("cat".into(), "2000".into()),
        ]
    }

    #[test]
    fn html_rows() {
        let site = site(HTML_SITE);
        let ctx = site.query_context(&params("the  matrix")).unwrap();
        assert_eq!(ctx.keywords, "the matrix");
        assert_eq!(ctx.categories, ["1", "2"]);
        let page = r#"<table class="results">
          <tr><th>Name</th></tr>
          <tr><td><a href="/browse?cat=2">HD</a></td><td><a class="title" href="/t/1">The.Matrix.1999.1080p.BluRay.x264-GRP</a></td>
              <td><a href="magnet:?xt=urn:btih:ABCDEF&dn=m">m</a></td><td class="size">8.5 GB</td>
              <td class="seeders">1,200</td><td class="leechers">30</td><td class="added">2024-03-05 07:08</td></tr>
          <tr><td><a class="title" href="/t/2">No link</a></td></tr>
        </table>"#;
        let releases = site.rows(page, &ctx).unwrap();
        assert_eq!(releases.len(), 1, "the row without a download is skipped");
        let r = &releases[0];
        assert_eq!(r.title, "The.Matrix.1999.1080p.BluRay.x264-GRP");
        assert_eq!(r.guid, "https://html.example/t/1");
        assert_eq!(r.info_hash.as_deref(), Some("abcdef"));
        assert_eq!(r.size, Some(9_126_805_504));
        assert_eq!((r.seeders, r.peers), (Some(1200), Some(1230)));
        assert_eq!(r.published.as_deref(), Some("2024-03-05T07:08:00Z"));
        assert_eq!(r.info.resolution.as_deref(), Some("1080p"));
    }

    #[test]
    fn json_rows_and_magnets_from_hashes() {
        let site = site(JSON_SITE);
        let ctx = site.query_context(&params("matrix")).unwrap();
        let body = r#"[{"id":"7","name":"The.Matrix.1999.2160p","info_hash":"0123ABCD","category":"207","added":"1700000000","size":"1000","seeders":"5","leechers":"1"}]"#;
        let releases = site.rows(body, &ctx).unwrap();
        let r = &releases[0];
        assert_eq!(
            r.download.as_deref(),
            Some("magnet:?xt=urn:btih:0123abcd&dn=The.Matrix.1999.2160p")
        );
        assert_eq!(r.guid, "https://json.example/description.php?id=7");
        assert_eq!(r.published.as_deref(), Some("2023-11-14T22:13:20Z"));
        assert!(site.rows("<html>not json</html>", &ctx).is_err());
    }

    #[test]
    fn xml_rows_as_written() {
        let site = site(XML_SITE);
        let ctx = site.query_context(&params("matrix")).unwrap();
        let body = r#"<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:torznab="http://torznab.com/schemas/2015/feed">
  <channel>
    <title>Example</title>
    <item>
      <title><![CDATA[The.Matrix.1999.MULTI.1080p & more]]></title>
      <link>https://xml.example/details/7</link>
      <size>1000</size>
      <pubDate>Sun, 18 Jan 2026 04:05:41 +0000</pubDate>
      <enclosure url="https://xml.example/dl/7.torrent?k=a&amp;b=c" length="1000" type="application/x-bittorrent"/>
      <torznab:attr name="category" value="2000"/>
      <torznab:attr name="seeders" value="12"/>
      <torznab:attr name="peers" value="15"/>
      <torznab:attr name="infohash" value="ABCDEF0123"/>
    </item>
  </channel>
</rss>"#;
        let releases = site.rows(body, &ctx).unwrap();
        assert_eq!(releases.len(), 1);
        let r = &releases[0];
        assert_eq!(r.title, "The.Matrix.1999.MULTi.FRENCH.1080p & more");
        assert_eq!(
            r.guid, "https://xml.example/details/7",
            "<link> keeps its text"
        );
        assert_eq!(
            r.download.as_deref(),
            Some("https://xml.example/dl/7.torrent?k=a&b=c")
        );
        assert_eq!(r.info_hash.as_deref(), Some("abcdef0123"));
        assert_eq!(
            (r.seeders, r.peers),
            (Some(12), Some(27)),
            "peers: seeders and leechers"
        );
        assert_eq!(r.size, Some(1000));
        assert_eq!(r.published.as_deref(), Some("2026-01-18T04:05:41Z"));
        assert!(site.rows("not xml at all", &ctx).is_err());
    }

    #[test]
    fn caps_and_episode_keywords() {
        let site = site(HTML_SITE);
        assert_eq!(site.caps().tv, ["q", "season", "ep"]);
        let p = vec![
            ("t".into(), "tvsearch".into()),
            ("q".into(), "Show".into()),
            ("season".into(), "1".into()),
            ("ep".into(), "2".into()),
        ];
        let ctx = site.query_context(&p).unwrap();
        assert_eq!(ctx.keywords, "Show S01E02");
        assert_eq!(ctx.query.get("Season").map(String::as_str), Some("1"));
    }
}
