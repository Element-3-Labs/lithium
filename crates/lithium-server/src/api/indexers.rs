//! Indexers (admins) and release search.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::types::Json as DbJson;
use utoipa::ToSchema;

use crate::AppState;
use crate::acquire::access::{self, Auth};
use crate::acquire::budget::{self, Origin, Outcome};
use crate::acquire::cardigann::{self, definition::Definition, definition::Setting, site, source};
use crate::acquire::indexer::{self, Caps, IndexerKind, Release, SearchQuery};
use crate::api::session::is_unique_violation;
use crate::auth::Admin;
use crate::auth::NOW;
use crate::error::{ApiError, ApiJson, ApiPath, ApiQuery};

/// An indexer as returned by the API; the key itself is never returned.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct Indexer {
    pub id: i64,
    pub name: String,
    pub kind: IndexerKind,
    pub url: String,
    pub api_key_set: bool,
    /// HTTP Basic auth user; the password is never returned.
    pub username: Option<String>,
    pub password_set: bool,
    pub cookie_set: bool,
    /// Share ratio for downloads from this indexer (0: no limit); none uses the global setting.
    pub seed_ratio: Option<f64>,
    /// Seeding time in minutes (0: no limit); none uses the global setting.
    pub seed_minutes: Option<i64>,
    /// Both the ratio and the time are needed before sharing stops (private trackers' minimums);
    /// otherwise either is enough.
    pub seed_both: bool,
    /// Its finished downloads leave the list once imported and done sharing; none uses the
    /// Downloads settings.
    pub remove_when_done: Option<bool>,
    /// Upload cap for its downloads in KB/s, on top of the global limits; none or 0: no cap.
    pub upload_limit: Option<i64>,
    #[schema(value_type = Vec<i64>)]
    pub categories: DbJson<Vec<i64>>,
    pub enabled: bool,
    pub priority: i64,
    #[schema(value_type = Caps)]
    pub caps: DbJson<Caps>,
    pub last_error: Option<String>,
    pub last_checked_at: Option<String>,
    /// Searches the server may make on its own per rolling hour (streaming libraries' checks).
    pub searches_per_hour: i64,
    /// Whether its torrents may be streamed (streaming libraries, playing a download while it
    /// downloads). Private sites start without it: their trackers often forbid it.
    pub allow_streaming: bool,
    /// The language of its releases whose name gives none (ISO 639-2); none: the original
    /// (English).
    pub default_language: Option<String>,
    /// The only languages kept from it; empty: any. MULTi releases always are.
    #[schema(value_type = Vec<String>)]
    pub languages: DbJson<Vec<String>>,
    /// The media types it is searched for: `movie`, `show`, `album`; empty: all.
    #[schema(value_type = Vec<String>)]
    pub media: DbJson<Vec<String>>,
    /// When the server's own searches resume (after a rest or a spent budget); none: now.
    #[sqlx(skip)]
    pub resumes_at: Option<String>,
    /// Sites: the definition they run (see `GET /indexers/catalog`).
    pub definition_id: Option<String>,
    /// Sites: their settings' values; secret ones are left out (see `secrets_set`).
    #[schema(value_type = std::collections::HashMap<String, serde_json::Value>)]
    pub settings: DbJson<serde_json::Map<String, serde_json::Value>>,
    /// Sites: the secret settings that hold a value.
    #[sqlx(skip)]
    pub secrets_set: Vec<String>,
    /// Sites: the settings their definition asks for.
    #[sqlx(skip)]
    pub setting_fields: Vec<Setting>,
    /// Sites: the links the site answers on (the first is used unless `sitelink` is set).
    #[sqlx(skip)]
    pub links: Vec<String>,
    #[serde(skip)]
    #[schema(ignore)]
    definition: Option<String>,
}

const COLUMNS: &str =
    "id, name, kind, url, api_key IS NOT NULL AS api_key_set, username, password IS NOT NULL AS password_set,
    cookie IS NOT NULL AS cookie_set, seed_ratio, seed_minutes, seed_both, remove_when_done, upload_limit, categories, enabled, priority, caps, last_error,
    last_checked_at, searches_per_hour, allow_streaming, default_language, languages, media, definition_id, settings, definition";

/// Fills in when each indexer's background searches resume, and leaves sites' secrets out.
async fn with_resume(
    state: &AppState,
    mut indexers: Vec<Indexer>,
) -> Result<Vec<Indexer>, ApiError> {
    for indexer in &mut indexers {
        if let Some(definition) = indexer
            .definition
            .take()
            .and_then(|d| Definition::parse(&d).ok())
        {
            let settings = std::mem::take(&mut indexer.settings.0);
            for (name, value) in settings {
                let kind = definition
                    .settings
                    .iter()
                    .find(|s| s.name == name)
                    .map_or("text", |s| s.kind.as_str());
                if site::is_secret(kind, &name) {
                    if value.as_str().is_some_and(|v| !v.is_empty()) {
                        indexer.secrets_set.push(name);
                    }
                } else {
                    indexer.settings.0.insert(name, value);
                }
            }
            indexer.setting_fields = definition.settings;
            indexer.links = definition.links;
        }
        if let Some(seconds) = state
            .budgets
            .resumes_in(indexer.id, indexer.searches_per_hour)
        {
            indexer.resumes_at = Some(
                sqlx::query_scalar("SELECT strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?)")
                    .bind(format!("+{seconds} seconds"))
                    .fetch_one(&state.db)
                    .await?,
            );
        }
    }
    Ok(indexers)
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct IndexerInput {
    pub name: Option<String>,
    pub kind: Option<IndexerKind>,
    /// Torznab/Newznab URL, e.g. a Prowlarr or Jackett feed.
    pub url: Option<String>,
    /// Write-only; an empty string removes it.
    pub api_key: Option<String>,
    /// HTTP Basic auth; an empty username removes both.
    pub username: Option<String>,
    /// Write-only; an empty string removes it.
    pub password: Option<String>,
    /// A `Cookie` header value sent to the indexer's host. Write-only; an empty string removes it.
    pub cookie: Option<String>,
    /// Minimum share ratio (0 to 100); null uses the global setting.
    #[serde(default, deserialize_with = "present_f64")]
    #[schema(value_type = Option<f64>)]
    pub seed_ratio: Option<Option<f64>>,
    /// Minimum seeding minutes; null uses the global setting.
    #[serde(default, deserialize_with = "present_i64")]
    #[schema(value_type = Option<i64>)]
    pub seed_minutes: Option<Option<i64>>,
    /// Both the ratio and the time are needed (default), or either is enough.
    pub seed_both: Option<bool>,
    /// Its finished downloads leave the list; null uses the Downloads settings.
    #[serde(default, deserialize_with = "present_bool")]
    #[schema(value_type = Option<bool>)]
    pub remove_when_done: Option<Option<bool>>,
    /// Upload cap in KB/s (0 to 1000000); null or 0: no cap.
    #[serde(default, deserialize_with = "present_i64")]
    #[schema(value_type = Option<i64>)]
    pub upload_limit: Option<Option<i64>>,
    pub categories: Option<Vec<i64>>,
    pub enabled: Option<bool>,
    pub priority: Option<i64>,
    /// Searches the server may make on its own per rolling hour, 1 to 1000 (default 60).
    pub searches_per_hour: Option<i64>,
    /// Whether its torrents may be streamed; new indexers allow it unless they are private sites.
    pub allow_streaming: Option<bool>,
    /// The language of its untagged releases (ISO 639-2); an empty string: the original (English).
    pub default_language: Option<String>,
    /// The only languages kept from it; an empty list: any.
    pub languages: Option<Vec<String>>,
    /// The media types it is searched for (`movie`, `show`, `album`); an empty list: all.
    pub media: Option<Vec<String>>,
    /// Sites: the catalog definition to add (with `kind: "cardigann"`).
    pub definition_id: Option<String>,
    /// Sites: values for the definition's settings, by name (`sitelink`: another of its links).
    /// Secret settings are write-only: an empty string removes one, a missing one is kept.
    #[schema(value_type = Option<std::collections::HashMap<String, serde_json::Value>>)]
    pub settings: Option<serde_json::Map<String, serde_json::Value>>,
}

/// Checks `incoming` against the definition's settings and merges it into `existing`.
fn site_settings(
    definition: &Definition,
    incoming: &serde_json::Map<String, serde_json::Value>,
    existing: serde_json::Map<String, serde_json::Value>,
) -> Result<serde_json::Map<String, serde_json::Value>, ApiError> {
    let mut out = existing;
    for (name, value) in incoming {
        let bad = |why: &str| ApiError::BadRequest(format!("setting {name}: {why}"));
        if name == "sitelink" {
            match value.as_str().map(str::trim) {
                Some("") | None => {
                    out.remove(name);
                }
                Some(link) => {
                    let ok = reqwest::Url::parse(link)
                        .is_ok_and(|u| matches!(u.scheme(), "http" | "https"));
                    if !ok {
                        return Err(bad("must be a full http(s) link"));
                    }
                    out.insert(name.clone(), serde_json::Value::String(link.to_owned()));
                }
            }
            continue;
        }
        let Some(setting) = definition
            .settings
            .iter()
            .find(|s| s.name == *name && !s.kind.starts_with("info"))
        else {
            return Err(ApiError::BadRequest(format!(
                "this site has no setting {name}"
            )));
        };
        match setting.kind.as_str() {
            "checkbox" => {
                let Some(on) = value.as_bool() else {
                    return Err(bad("must be true or false"));
                };
                out.insert(name.clone(), serde_json::Value::Bool(on));
            }
            kind => {
                let Some(text) = value.as_str() else {
                    return Err(bad("must be text"));
                };
                if text.len() > 4096 || text.contains(['\r', '\n']) {
                    return Err(bad("must be one line of at most 4096 characters"));
                }
                if kind == "select" && !setting.options.iter().any(|o| o.value == text) {
                    return Err(bad("isn't one of its choices"));
                }
                if text.is_empty() && site::is_secret(kind, name) {
                    out.remove(name);
                } else {
                    out.insert(name.clone(), serde_json::Value::String(text.to_owned()));
                }
            }
        }
    }
    Ok(out)
}

/// The catalog's definition `id`, refused when the engine can't run it.
async fn catalog_definition(state: &AppState, id: &str) -> Result<(String, Definition), ApiError> {
    let (yaml, unsupported): (String, Option<String>) =
        sqlx::query_as("SELECT yaml, unsupported FROM indexer_catalog WHERE id = ?")
            .bind(id)
            .fetch_optional(&state.db)
            .await?
            .ok_or_else(|| ApiError::BadRequest("this site isn't in the catalog".into()))?;
    if let Some(reason) = unsupported {
        return Err(ApiError::BadRequest(format!(
            "this site can't be added: {reason}"
        )));
    }
    let definition =
        Definition::parse(&yaml).map_err(|e| ApiError::BadRequest(format!("{e:#}")))?;
    Ok((yaml, definition))
}

#[derive(Debug, Serialize, ToSchema)]
pub struct TestResult {
    pub ok: bool,
    pub error: Option<String>,
    pub caps: Caps,
}

/// Tells a field sent as `null` (`Some(None)`) from a missing one (`None`).
fn present_f64<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Option<f64>>, D::Error> {
    Option::<f64>::deserialize(d).map(Some)
}

fn present_i64<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Option<i64>>, D::Error> {
    Option::<i64>::deserialize(d).map(Some)
}

fn present_bool<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Option<bool>>, D::Error> {
    Option::<bool>::deserialize(d).map(Some)
}

/// Stores the sharing fields given (already validated); returns whether the upload cap changed.
async fn save_sharing(state: &AppState, id: i64, input: &IndexerInput) -> Result<bool, ApiError> {
    let before: Option<i64> = sqlx::query_scalar("SELECT upload_limit FROM indexers WHERE id = ?")
        .bind(id)
        .fetch_one(&state.db)
        .await?;
    sqlx::query(
        "UPDATE indexers SET seed_both = coalesce(?1, seed_both),
            remove_when_done = CASE WHEN ?2 THEN ?3 ELSE remove_when_done END,
            upload_limit = CASE WHEN ?4 THEN ?5 ELSE upload_limit END
         WHERE id = ?6",
    )
    .bind(input.seed_both)
    .bind(input.remove_when_done.is_some())
    .bind(input.remove_when_done.flatten())
    .bind(input.upload_limit.is_some())
    .bind(input.upload_limit.flatten().filter(|&k| k > 0))
    .bind(id)
    .execute(&state.db)
    .await?;
    let after = input.upload_limit.map_or(before, |l| l.filter(|&k| k > 0));
    Ok(after != before)
}

/// Stores the languages given (already validated); returns whether they changed.
async fn save_languages(state: &AppState, id: i64, input: &IndexerInput) -> Result<bool, ApiError> {
    if input.default_language.is_none() && input.languages.is_none() {
        return Ok(false);
    }
    let default = input
        .default_language
        .as_deref()
        .map(|c| c.trim().to_ascii_lowercase());
    let languages = match &input.languages {
        Some(list) => Some(
            serde_json::to_string(&crate::library::language_codes(list)?)
                .map_err(anyhow::Error::from)?,
        ),
        None => None,
    };
    let changed = sqlx::query(
        "UPDATE indexers SET
            default_language = CASE WHEN ?1 IS NULL THEN default_language WHEN ?1 = '' THEN NULL ELSE ?1 END,
            languages = coalesce(?2, languages)
         WHERE id = ?3 AND (default_language IS NOT CASE WHEN ?1 IS NULL THEN default_language WHEN ?1 = '' THEN NULL ELSE ?1 END
            OR languages != coalesce(?2, languages))",
    )
    .bind(default)
    .bind(languages)
    .bind(id)
    .execute(&state.db)
    .await?
    .rows_affected();
    Ok(changed > 0)
}

/// The media types an indexer may be limited to.
const MEDIA: [&str; 3] = ["movie", "show", "album"];

/// Whether an indexer used for `media` (empty: all) is searched for `kind` (none: free text).
pub fn serves(media: &[String], kind: Option<&str>) -> bool {
    media.is_empty() || kind.is_none_or(|k| media.iter().any(|m| m == k))
}

/// Each indexer's media types (empty: all), to match releases found with no type (feeds).
pub async fn media_types(
    db: &sqlx::SqlitePool,
) -> Result<std::collections::HashMap<i64, Vec<String>>, sqlx::Error> {
    let rows: Vec<(i64, DbJson<Vec<String>>)> = sqlx::query_as("SELECT id, media FROM indexers")
        .fetch_all(db)
        .await?;
    Ok(rows.into_iter().map(|(id, media)| (id, media.0)).collect())
}

/// Whether a release from `indexer` may go to a library of indexers `only` (none: all), for
/// `kind`: the library takes that indexer, and the indexer is used for that type.
pub fn takes(
    media: &std::collections::HashMap<i64, Vec<String>>,
    only: Option<&[i64]>,
    indexer: i64,
    kind: &str,
) -> bool {
    only.is_none_or(|ids| ids.contains(&indexer))
        && serves(
            media.get(&indexer).map_or(&[][..], Vec::as_slice),
            Some(kind),
        )
}

/// Stores the media types given (already validated).
async fn save_media(state: &AppState, id: i64, input: &IndexerInput) -> Result<(), ApiError> {
    let Some(media) = &input.media else {
        return Ok(());
    };
    let media: Vec<&str> = MEDIA
        .into_iter()
        .filter(|m| media.iter().any(|x| x == m))
        .collect();
    sqlx::query("UPDATE indexers SET media = ? WHERE id = ?")
        .bind(serde_json::to_string(&media).map_err(anyhow::Error::from)?)
        .bind(id)
        .execute(&state.db)
        .await?;
    Ok(())
}

fn validate(input: &IndexerInput) -> Result<(), ApiError> {
    if let Some(bad) = input
        .media
        .iter()
        .flatten()
        .find(|m| !MEDIA.contains(&m.as_str()))
    {
        return Err(ApiError::BadRequest(format!(
            "unknown media type {bad:?}: use movie, show or album"
        )));
    }
    if let Some(languages) = &input.languages {
        crate::library::language_codes(languages)?;
    }
    if let Some(code) = input
        .default_language
        .as_deref()
        .filter(|c| !c.trim().is_empty())
    {
        crate::library::language_codes(&[code.to_owned()])?;
    }
    if let Some(Some(ratio)) = input.seed_ratio
        && !(0.0..=100.0).contains(&ratio)
    {
        return Err(ApiError::BadRequest("seed_ratio must be 0 to 100".into()));
    }
    if let Some(Some(minutes)) = input.seed_minutes
        && !(0..=525_600).contains(&minutes)
    {
        return Err(ApiError::BadRequest(
            "seed_minutes must be 0 to 525600 (a year)".into(),
        ));
    }
    if let Some(Some(kbps)) = input.upload_limit
        && !(0..=1_000_000).contains(&kbps)
    {
        return Err(ApiError::BadRequest(
            "upload_limit must be 0 to 1000000 KB/s".into(),
        ));
    }
    for (name, value) in [
        ("username", &input.username),
        ("password", &input.password),
        ("cookie", &input.cookie),
    ] {
        if let Some(value) = value
            && (value.len() > 4096 || value.contains(['\r', '\n']))
        {
            return Err(ApiError::BadRequest(format!(
                "{name} must be one line of at most 4096 characters"
            )));
        }
    }
    if let Some(name) = &input.name
        && !(1..=100).contains(&name.trim().chars().count())
    {
        return Err(ApiError::BadRequest(
            "name must be 1 to 100 characters".into(),
        ));
    }
    if let Some(url) = &input.url {
        let parsed = reqwest::Url::parse(url.trim())
            .map_err(|_| ApiError::BadRequest("url must be a full http(s) URL".into()))?;
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err(ApiError::BadRequest(
                "url must be a full http(s) URL".into(),
            ));
        }
    }
    if input.priority.is_some_and(|p| !(1..=50).contains(&p)) {
        return Err(ApiError::BadRequest("priority must be 1 to 50".into()));
    }
    if input
        .searches_per_hour
        .is_some_and(|n| !(1..=1000).contains(&n))
    {
        return Err(ApiError::BadRequest(
            "searches_per_hour must be 1 to 1000".into(),
        ));
    }
    Ok(())
}

fn non_empty(value: &Option<String>) -> Option<&str> {
    value.as_deref().map(str::trim).filter(|v| !v.is_empty())
}

async fn find(state: &AppState, id: i64) -> Result<Indexer, ApiError> {
    let indexer: Indexer = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM indexers WHERE id = ?"
    )))
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)?;
    Ok(with_resume(state, vec![indexer]).await?.remove(0))
}

/// Fetches the indexer's capabilities and records the outcome. A site signs in (when it has a
/// sign-in), then must answer a search with no keywords.
async fn check(state: &AppState, id: i64) -> Result<TestResult, ApiError> {
    let solver = access::solver(&state.db).await?;
    let outcome = match cardigann::load(&state.db, id).await? {
        Some(site) => {
            let latest = [
                ("t".to_owned(), "search".to_owned()),
                ("q".to_owned(), String::new()),
            ];
            async {
                site.login(solver.as_deref()).await?;
                site.search(solver.as_deref(), &latest).await?;
                anyhow::Ok(site.caps())
            }
            .await
        }
        None => {
            let auth = Auth::load(&state.db, id).await?.ok_or(ApiError::NotFound)?;
            let params = [("t".to_owned(), "caps".to_owned())];
            match indexer::fetch(
                &state.metadata.http.client,
                &auth,
                solver.as_deref(),
                &params,
            )
            .await
            {
                Ok(body) => indexer::parse_caps(&body),
                Err(e) => Err(e),
            }
        }
    };
    let (caps, error) = match outcome {
        Ok(caps) => (caps, None),
        Err(e) => (Caps::default(), Some(format!("{e:#}"))),
    };
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE indexers SET caps = CASE WHEN ?1 IS NULL THEN ?2 ELSE caps END, last_error = ?1, last_checked_at = {NOW}
         WHERE id = ?3"
    )))
    .bind(&error)
    .bind(serde_json::to_string(&caps).map_err(anyhow::Error::from)?)
    .bind(id)
    .execute(&state.db)
    .await?;
    Ok(TestResult {
        ok: error.is_none(),
        error,
        caps,
    })
}

/// All indexers.
#[utoipa::path(operation_id = "list_indexers", get, path = "/indexers", tag = "acquisition",
    responses((status = 200, body = Vec<Indexer>), (status = 403, body = crate::error::Problem)))]
pub async fn list(State(state): State<AppState>, _: Admin) -> Result<Json<Vec<Indexer>>, ApiError> {
    let indexers = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM indexers ORDER BY priority, name"
    )))
    .fetch_all(&state.db)
    .await?;
    Ok(Json(with_resume(&state, indexers).await?))
}

/// Adds an indexer and checks it.
#[utoipa::path(operation_id = "create_indexer", post, path = "/indexers", tag = "acquisition", request_body = IndexerInput,
    responses((status = 201, body = Indexer), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn create(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(input): ApiJson<IndexerInput>,
) -> Result<(StatusCode, Json<Indexer>), ApiError> {
    validate(&input)?;
    if input.kind == Some(IndexerKind::Cardigann) {
        return create_site(&state, &input).await;
    }
    let (Some(name), Some(kind), Some(url)) = (&input.name, input.kind, &input.url) else {
        return Err(ApiError::BadRequest(
            "name, kind and url are required".into(),
        ));
    };
    let id: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO indexers (name, kind, url, api_key, username, password, cookie, seed_ratio, seed_minutes,
            categories, enabled, priority, searches_per_hour, allow_streaming, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, {NOW}) RETURNING id"
    )))
    .bind(name.trim())
    .bind(kind)
    .bind(url.trim())
    .bind(
        input
            .api_key
            .as_deref()
            .map(str::trim)
            .filter(|k| !k.is_empty()),
    )
    .bind(non_empty(&input.username))
    .bind(non_empty(&input.username).and(input.password.as_deref().filter(|p| !p.is_empty())))
    .bind(non_empty(&input.cookie))
    .bind(input.seed_ratio.flatten())
    .bind(input.seed_minutes.flatten())
    .bind(
        serde_json::to_string(&input.categories.clone().unwrap_or_default())
            .map_err(anyhow::Error::from)?,
    )
    .bind(input.enabled.unwrap_or(true))
    .bind(input.priority.unwrap_or(25))
    .bind(input.searches_per_hour.unwrap_or(60))
    .bind(input.allow_streaming.unwrap_or(true))
    .fetch_one(&state.db)
    .await?;
    save_languages(&state, id, &input).await?;
    save_media(&state, id, &input).await?;
    save_sharing(&state, id, &input).await?;
    // Ids are reused: a new indexer doesn't inherit a removed one's rest.
    state.budgets.forget(id);
    check(&state, id).await?;
    Ok((StatusCode::CREATED, Json(find(&state, id).await?)))
}

/// Adds a site from the catalog, then checks it.
async fn create_site(
    state: &AppState,
    input: &IndexerInput,
) -> Result<(StatusCode, Json<Indexer>), ApiError> {
    let Some(definition_id) = input.definition_id.as_deref() else {
        return Err(ApiError::BadRequest(
            "definition_id is required for a site".into(),
        ));
    };
    let (yaml, definition) = catalog_definition(state, definition_id).await?;
    let settings = site_settings(
        &definition,
        input.settings.as_ref().unwrap_or(&serde_json::Map::new()),
        serde_json::Map::new(),
    )?;
    let name = input
        .name
        .as_deref()
        .map(str::trim)
        .filter(|n| !n.is_empty())
        .unwrap_or(&definition.name);
    let url = settings
        .get("sitelink")
        .and_then(|l| l.as_str())
        .or(definition.links.first().map(String::as_str))
        .unwrap_or_default()
        .to_owned();
    let id: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO indexers (name, kind, url, definition_id, definition, settings, seed_ratio, seed_minutes,
            categories, enabled, priority, searches_per_hour, allow_streaming, created_at)
         VALUES (?, 'cardigann', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, {NOW}) RETURNING id"
    )))
    .bind(name.chars().take(100).collect::<String>())
    .bind(url)
    .bind(&definition.id)
    .bind(&yaml)
    .bind(serde_json::Value::Object(settings).to_string())
    .bind(input.seed_ratio.flatten())
    .bind(input.seed_minutes.flatten())
    .bind(serde_json::to_string(&input.categories.clone().unwrap_or_default()).map_err(anyhow::Error::from)?)
    .bind(input.enabled.unwrap_or(true))
    .bind(input.priority.unwrap_or(25))
    .bind(input.searches_per_hour.unwrap_or(60))
    .bind(
        input
            .allow_streaming
            .unwrap_or(definition.kind != "private"),
    )
    .fetch_one(&state.db)
    .await?;
    save_languages(state, id, input).await?;
    save_media(state, id, input).await?;
    save_sharing(state, id, input).await?;
    state.budgets.forget(id);
    site::Site::sign_out(id);
    check(state, id).await?;
    Ok((StatusCode::CREATED, Json(find(state, id).await?)))
}

/// Changes an indexer; a changed URL or key is checked again.
#[utoipa::path(operation_id = "update_indexer", patch, path = "/indexers/{id}", tag = "acquisition",
    params(("id" = i64, Path, description = "Indexer id")), request_body = IndexerInput,
    responses((status = 200, body = Indexer), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn update(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(input): ApiJson<IndexerInput>,
) -> Result<Json<Indexer>, ApiError> {
    validate(&input)?;
    let existing = find(&state, id).await?;
    let is_site = existing.kind == IndexerKind::Cardigann;
    if input
        .kind
        .is_some_and(|k| (k == IndexerKind::Cardigann) != is_site)
    {
        return Err(ApiError::BadRequest(
            "an indexer can't change between a feed and a site".into(),
        ));
    }
    if let Some(incoming) = &input.settings {
        if !is_site {
            return Err(ApiError::BadRequest("only sites have settings".into()));
        }
        let (yaml, stored): (Option<String>, String) =
            sqlx::query_as("SELECT definition, settings FROM indexers WHERE id = ?")
                .bind(id)
                .fetch_one(&state.db)
                .await?;
        let definition = Definition::parse(yaml.as_deref().unwrap_or_default())
            .map_err(|e| ApiError::BadRequest(format!("{e:#}")))?;
        let merged = site_settings(
            &definition,
            incoming,
            serde_json::from_str(&stored).unwrap_or_default(),
        )?;
        let url = merged
            .get("sitelink")
            .and_then(|l| l.as_str())
            .or(definition.links.first().map(String::as_str))
            .unwrap_or_default()
            .to_owned();
        sqlx::query("UPDATE indexers SET settings = ?, url = ? WHERE id = ?")
            .bind(serde_json::Value::Object(merged).to_string())
            .bind(url)
            .bind(id)
            .execute(&state.db)
            .await?;
    }
    let key = input.api_key.as_deref().map(str::trim);
    sqlx::query(
        "UPDATE indexers SET name = coalesce(?1, name), kind = coalesce(?2, kind), url = coalesce(?3, url),
            api_key = CASE WHEN ?4 IS NULL THEN api_key WHEN ?4 = '' THEN NULL ELSE ?4 END,
            categories = coalesce(?5, categories), enabled = coalesce(?6, enabled), priority = coalesce(?7, priority),
            username = CASE WHEN ?9 IS NULL THEN username WHEN ?9 = '' THEN NULL ELSE ?9 END,
            password = CASE WHEN ?9 = '' THEN NULL WHEN ?10 IS NULL THEN password WHEN ?10 = '' THEN NULL ELSE ?10 END,
            cookie = CASE WHEN ?11 IS NULL THEN cookie WHEN ?11 = '' THEN NULL ELSE ?11 END,
            seed_ratio = CASE WHEN ?12 THEN ?13 ELSE seed_ratio END,
            seed_minutes = CASE WHEN ?14 THEN ?15 ELSE seed_minutes END,
            searches_per_hour = coalesce(?16, searches_per_hour),
            allow_streaming = coalesce(?17, allow_streaming)
         WHERE id = ?8",
    )
    .bind(input.name.as_deref().map(str::trim))
    .bind(input.kind)
    .bind(input.url.as_deref().map(str::trim))
    .bind(key)
    .bind(input.categories.as_ref().map(|c| serde_json::to_string(c).unwrap_or_default()))
    .bind(input.enabled)
    .bind(input.priority)
    .bind(id)
    .bind(input.username.as_deref().map(str::trim))
    .bind(input.password.as_deref())
    .bind(input.cookie.as_deref().map(str::trim))
    .bind(input.seed_ratio.is_some())
    .bind(input.seed_ratio.flatten())
    .bind(input.seed_minutes.is_some())
    .bind(input.seed_minutes.flatten())
    .bind(input.searches_per_hour)
    .bind(input.allow_streaming)
    .execute(&state.db)
    .await?;
    save_media(&state, id, &input).await?;
    // A new upload cap: its running downloads are added again with it.
    if save_sharing(&state, id, &input).await? {
        state.torrents.spawn_reapply_caps(Some(id));
    }
    // Other languages: streaming titles are checked again soon, as the releases kept change.
    if save_languages(&state, id, &input).await? {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE availability SET next_check_at = {NOW}"
        )))
        .execute(&state.db)
        .await?;
        state.availability.request(&state);
    }
    // Streaming turned off: titles that would stream from it look for another release.
    if input.allow_streaming == Some(false) && existing.allow_streaming {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE availability SET state = 'pending', next_check_at = {NOW} WHERE indexer_id = ?"
        )))
        .bind(id)
        .execute(&state.db)
        .await?;
        state.availability.request(&state);
    }
    let credentials = input.username.is_some()
        || input.password.is_some()
        || input.cookie.is_some()
        || input.settings.is_some();
    if input.url.is_some() || key.is_some() || input.kind.is_some() || credentials {
        site::Site::sign_out(id);
        // Another address or sign-in: the rest earned by the old one doesn't apply.
        state.budgets.forget(id);
        sqlx::query("UPDATE indexers SET rests_until = NULL WHERE id = ?")
            .bind(id)
            .execute(&state.db)
            .await?;
        check(&state, id).await?;
    }
    Ok(Json(find(&state, id).await?))
}

/// Removes an indexer.
#[utoipa::path(operation_id = "delete_indexer", delete, path = "/indexers/{id}", tag = "acquisition",
    params(("id" = i64, Path, description = "Indexer id")),
    responses((status = 204, description = "Removed"), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn delete(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    let mut tx = crate::db::begin_write(&state.db).await?;
    let deleted = sqlx::query("DELETE FROM indexers WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    if deleted.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    // It leaves every streaming library's list.
    sqlx::query(
        "UPDATE libraries SET indexer_ids = (SELECT json_group_array(value) FROM json_each(libraries.indexer_ids) WHERE value != ?1)
         WHERE indexer_ids IS NOT NULL AND EXISTS (SELECT 1 FROM json_each(libraries.indexer_ids) WHERE value = ?1)",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    state.budgets.forget(id);
    Ok(StatusCode::NO_CONTENT)
}

/// Checks an indexer's capabilities now.
#[utoipa::path(operation_id = "test_indexer", post, path = "/indexers/{id}/test", tag = "acquisition",
    params(("id" = i64, Path, description = "Indexer id")),
    responses((status = 200, body = TestResult), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn test(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<TestResult>, ApiError> {
    find(&state, id).await?;
    Ok(Json(check(&state, id).await?))
}

/// Searches every enabled indexer in parallel. Background searches skip indexers that are resting
/// or over their budget (see [`crate::acquire::budget`]); every search counts toward it.
/// `streaming`: only the indexers whose torrents may be streamed.
pub async fn search_all(
    state: &AppState,
    query: &SearchQuery,
    origin: Origin,
    only: Option<&[i64]>,
    streaming: bool,
) -> Result<Vec<Release>, ApiError> {
    #[derive(sqlx::FromRow)]
    struct Row {
        id: i64,
        name: String,
        kind: IndexerKind,
        #[sqlx(flatten)]
        auth: Auth,
        categories: DbJson<Vec<i64>>,
        caps: DbJson<Caps>,
        priority: i64,
        searches_per_hour: i64,
        definition: Option<String>,
        settings: DbJson<serde_json::Map<String, serde_json::Value>>,
        default_language: Option<String>,
        languages: DbJson<Vec<String>>,
        media: DbJson<Vec<String>>,
    }
    let rows: Vec<Row> = sqlx::query_as(
        "SELECT id, name, kind, url, api_key, username, password, cookie, categories, caps, priority,
                searches_per_hour, definition, settings, default_language, languages, media
         FROM indexers WHERE enabled AND (allow_streaming OR NOT ?) ORDER BY priority, id",
    )
    .bind(streaming)
    .fetch_all(&state.db)
    .await?;
    // Only these indexers (a streaming library's), before any budget is spent.
    let rows = rows
        .into_iter()
        .filter(|row| only.is_none_or(|ids| ids.contains(&row.id)))
        // Only those used for this media type.
        .filter(|row| serves(&row.media.0, query.kind.as_deref()))
        // An indexer keeping only other languages has nothing wanted.
        .filter(|row| {
            query.languages.is_empty()
                || row.languages.0.is_empty()
                || row.languages.0.iter().any(|l| query.languages.contains(l))
        })
        .filter(|row| state.budgets.admit(row.id, row.searches_per_hour, origin));
    let solver = access::solver(&state.db).await?;
    let mut tasks = tokio::task::JoinSet::new();
    for row in rows {
        let client = state.metadata.http.client.clone();
        let params = indexer::params(query, &row.caps, &row.categories);
        let solver = solver.clone();
        tasks.spawn(async move {
            let result = async {
                if row.kind == IndexerKind::Cardigann {
                    let definition =
                        Definition::parse(row.definition.as_deref().unwrap_or_default())?;
                    let site = site::Site::new(row.id, &row.name, definition, &row.settings.0)?;
                    return site.search(solver.as_deref(), &params).await;
                }
                let body = indexer::fetch(&client, &row.auth, solver.as_deref(), &params).await?;
                indexer::parse_feed(&body, row.id, &row.name, row.kind)
            }
            .await;
            let result = result.map(|found| {
                in_languages(found, row.default_language.as_deref(), &row.languages.0)
            });
            (row.id, row.priority, result)
        });
    }
    let mut releases: Vec<(i64, Release)> = Vec::new();
    while let Some(done) = tasks.join_next().await {
        let Ok((id, priority, result)) = done else {
            continue;
        };
        // The rest kept for a restart: ended by an answer, set by a rate limit or challenge.
        let (error, rest) = match result {
            Ok(found) => {
                state.budgets.record(id, Outcome::Ok);
                releases.extend(found.into_iter().map(|mut r| {
                    r.priority = priority;
                    (priority, r)
                }));
                (None, "clear".to_owned())
            }
            Err(e) => {
                let rest = state.budgets.record(id, budget::outcome_of(&e));
                let rest = rest.map_or("keep".to_owned(), |r| format!("+{} seconds", r.as_secs()));
                (Some(format!("{e:#}")), rest)
            }
        };
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE indexers SET last_error = ?1, last_checked_at = {NOW},
                    rests_until = CASE ?3 WHEN 'keep' THEN rests_until WHEN 'clear' THEN NULL
                                  ELSE strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?3) END
             WHERE id = ?2"
        )))
        .bind(error)
        .bind(id)
        .bind(rest)
        .execute(&state.db)
        .await?;
    }
    // One entry per release: by info hash, else guid; the higher-priority indexer wins.
    releases.sort_by_key(|(priority, _)| *priority);
    let mut seen = std::collections::HashSet::new();
    let mut unique: Vec<Release> = releases
        .into_iter()
        .map(|(_, r)| r)
        .filter(|r| !r.is_placeholder())
        .filter(|r| seen.insert(r.info_hash.clone().unwrap_or_else(|| r.guid.clone())))
        .collect();
    unique.sort_by_key(|r| std::cmp::Reverse(r.seeders.unwrap_or(0)));
    Ok(unique)
}

/// An indexer's releases with its languages applied: those naming no language (and not
/// subtitled) take its `default` one, and only those in `kept` stay (empty: all).
pub fn in_languages(
    releases: Vec<Release>,
    default: Option<&str>,
    kept: &[String],
) -> Vec<Release> {
    releases
        .into_iter()
        .map(|mut r| {
            if let Some(default) = default
                && r.info.languages.is_empty()
                && r.info.subtitles.is_empty()
            {
                r.info.languages.push(default.to_owned());
            }
            r
        })
        .filter(|r| crate::acquire::decide::speaks(&r.info, kept))
        .collect()
}

/// A release with the quality profile's decision on it, when one was asked for.
#[derive(Debug, Serialize, ToSchema)]
pub struct FoundRelease {
    #[serde(flatten)]
    pub release: Release,
    pub decision: Option<crate::acquire::decide::Decision>,
    /// Already in Downloads (the same torrent, by its hash or the grab that added it).
    pub in_downloads: bool,
    /// How sure Lithium is that it's the wanted title (0–100), for releases found for one.
    pub confidence: Option<i64>,
    /// What the confidence is made of: "title matches", "year off by one"…
    pub confidence_reasons: Vec<String>,
}

/// Marks the releases already in Downloads: their torrent's hash (given, or in their magnet
/// link) is a download's, or an earlier grab of the same release (its guid) added one.
pub async fn mark_downloading(
    state: &AppState,
    found: &mut [FoundRelease],
) -> Result<(), ApiError> {
    let hashes: std::collections::HashSet<String> =
        sqlx::query_scalar("SELECT lower(info_hash) FROM downloads WHERE purpose != 'stream'")
            .fetch_all(&state.db)
            .await?
            .into_iter()
            .collect();
    let guids: std::collections::HashSet<String> = sqlx::query_scalar(
        "SELECT g.guid FROM grab_history g JOIN downloads d ON lower(d.info_hash) = lower(g.info_hash)
         WHERE g.guid IS NOT NULL AND d.purpose != 'stream'",
    )
    .fetch_all(&state.db)
    .await?
    .into_iter()
    .collect();
    for f in found.iter_mut() {
        let magnet_hash = f.release.download.as_deref().and_then(|link| {
            let at = link.to_ascii_lowercase().find("xt=urn:btih:")? + "xt=urn:btih:".len();
            Some(link[at..].split('&').next()?.to_ascii_lowercase())
        });
        f.in_downloads = guids.contains(&f.release.guid)
            || f.release
                .info_hash
                .iter()
                .chain(magnet_hash.iter())
                .any(|h| hashes.contains(&h.to_ascii_lowercase()));
    }
    Ok(())
}

/// Judges releases with a profile: accepted first, best score first. `kind` and `episodes` as
/// [`crate::acquire::decide::evaluate`] takes them.
pub fn judge(
    releases: Vec<Release>,
    rules: Option<&crate::acquire::decide::ProfileRules>,
    kind: &str,
    episodes: i64,
) -> Vec<FoundRelease> {
    let mut found: Vec<FoundRelease> = releases
        .into_iter()
        .map(|release| FoundRelease {
            decision: rules
                .map(|r| crate::acquire::decide::evaluate(&release, r, kind, episodes, None, None)),
            release,
            in_downloads: false,
            confidence: None,
            confidence_reasons: Vec::new(),
        })
        .collect();
    if rules.is_some() {
        found.sort_by_key(|f| {
            let d = f.decision.as_ref().expect("judged");
            (std::cmp::Reverse(d.accepted), std::cmp::Reverse(d.score))
        });
    }
    found
}

/// Searches every enabled indexer and merges the results (admins).
#[utoipa::path(operation_id = "search_releases", get, path = "/releases/search", tag = "acquisition", params(SearchQuery),
    responses((status = 200, body = Vec<FoundRelease>), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn search(
    State(state): State<AppState>,
    _: Admin,
    ApiQuery(query): ApiQuery<SearchQuery>,
) -> Result<Json<Vec<FoundRelease>>, ApiError> {
    let has_target = query.q.as_deref().is_some_and(|q| !q.trim().is_empty())
        || query.imdb.is_some()
        || query.tmdb.is_some()
        || query.tvdb.is_some();
    if !has_target {
        return Err(ApiError::BadRequest("give q, imdb, tmdb or tvdb".into()));
    }
    let rules = match query.profile {
        Some(id) => Some(
            crate::api::quality_profiles::find(&state, id)
                .await?
                .rules(),
        ),
        None => None,
    };
    // shortcut: a season pack found without a wanted show counts as 10 episodes; the show's list would tell.
    let kind = query.kind.as_deref().unwrap_or("movie");
    let releases = search_all(&state, &query, Origin::Direct, None, false).await?;
    let mut found = judge(releases, rules.as_ref(), kind, 10);
    mark_downloading(&state, &mut found).await?;
    Ok(Json(found))
}

/// Settings shared by all indexers.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct IndexerSettings {
    /// A FlareSolverr-compatible service that passes anti-bot challenges; none turns it off.
    pub solver_url: Option<String>,
}

/// Settings shared by all indexers (admins).
#[utoipa::path(operation_id = "get_indexer_settings", get, path = "/settings/indexers", tag = "settings",
    responses((status = 200, body = IndexerSettings), (status = 403, body = crate::error::Problem)))]
pub async fn get_settings(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<IndexerSettings>, ApiError> {
    Ok(Json(IndexerSettings {
        solver_url: access::solver(&state.db).await?,
    }))
}

#[utoipa::path(operation_id = "update_indexer_settings", put, path = "/settings/indexers", tag = "settings", request_body = IndexerSettings,
    responses((status = 200, body = IndexerSettings), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn update_settings(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiJson(body): ApiJson<IndexerSettings>,
) -> Result<Json<IndexerSettings>, ApiError> {
    let url = body
        .solver_url
        .as_deref()
        .map(str::trim)
        .filter(|u| !u.is_empty());
    if let Some(url) = url {
        let parsed = reqwest::Url::parse(url).map_err(|_| {
            ApiError::BadRequest("the solver URL must be a full http(s) URL".into())
        })?;
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err(ApiError::BadRequest(
                "the solver URL must be a full http(s) URL".into(),
            ));
        }
    }
    crate::metadata::set_setting(&state.db, access::SETTING_SOLVER, url).await?;
    get_settings(State(state), Admin(current)).await
}

/// Where site definitions come from: a link to a folder of them (a GitHub folder, or a listing in
/// GitHub's format), one definition's link, or a folder on the server.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct DefinitionSource {
    pub id: i64,
    pub url: String,
    pub refreshed_at: Option<String>,
    /// Why the last refresh failed; its last definitions are kept.
    pub error: Option<String>,
    /// How many definitions it gave.
    pub definitions: i64,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct DefinitionSources {
    pub sources: Vec<DefinitionSource>,
    /// Whether they are being read now.
    pub refreshing: bool,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct PutDefinitionSource {
    /// A link (http or https) or a folder on the server.
    pub url: String,
}

const SOURCE_COLUMNS: &str = "id, url, refreshed_at, error,
    (SELECT count(*) FROM indexer_definitions d WHERE d.source_id = indexer_definition_sources.id) AS definitions";

async fn definition_source(state: &AppState, id: i64) -> Result<DefinitionSource, ApiError> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {SOURCE_COLUMNS} FROM indexer_definition_sources WHERE id = ?"
    )))
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)
}

fn source_url(body: &PutDefinitionSource) -> Result<&str, ApiError> {
    let url = body.url.trim();
    source::validate(url).map_err(ApiError::BadRequest)?;
    Ok(url)
}

fn source_taken(e: sqlx::Error) -> ApiError {
    if is_unique_violation(&e) {
        ApiError::Conflict("this source is already in the list".into())
    } else {
        e.into()
    }
}

/// The sources of site definitions, in the order they were added (admins). None by default. A site
/// several of them define is taken from the first.
#[utoipa::path(operation_id = "list_definition_sources", get, path = "/indexers/sources", tag = "acquisition",
    responses((status = 200, body = DefinitionSources), (status = 403, body = crate::error::Problem)))]
pub async fn sources(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<DefinitionSources>, ApiError> {
    // Read first: a refresh that ends meanwhile is then told at the next call, not lost.
    let refreshing = source::refreshing();
    let sources = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {SOURCE_COLUMNS} FROM indexer_definition_sources ORDER BY id"
    )))
    .fetch_all(&state.db)
    .await?;
    Ok(Json(DefinitionSources {
        sources,
        refreshing,
    }))
}

/// Adds a source of site definitions and reads it, in the background (admins).
#[utoipa::path(operation_id = "create_definition_source", post, path = "/indexers/sources", tag = "acquisition", request_body = PutDefinitionSource,
    responses((status = 201, body = DefinitionSource), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem), (status = 409, body = crate::error::Problem)))]
pub async fn create_source(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<PutDefinitionSource>,
) -> Result<(StatusCode, Json<DefinitionSource>), ApiError> {
    let id = sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO indexer_definition_sources (url, created_at) VALUES (?, {NOW})"
    )))
    .bind(source_url(&body)?)
    .execute(&state.db)
    .await
    .map_err(source_taken)?
    .last_insert_rowid();
    source::refresh_in_background(&state);
    Ok((
        StatusCode::CREATED,
        Json(definition_source(&state, id).await?),
    ))
}

/// Changes a source's link and reads it again, in the background (admins). Sites added from it stay.
#[utoipa::path(operation_id = "update_definition_source", put, path = "/indexers/sources/{id}", tag = "acquisition", request_body = PutDefinitionSource,
    params(("id" = i64, Path, description = "Source id")),
    responses((status = 200, body = DefinitionSource), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem), (status = 409, body = crate::error::Problem)))]
pub async fn update_source(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<PutDefinitionSource>,
) -> Result<Json<DefinitionSource>, ApiError> {
    let url = source_url(&body)?;
    if definition_source(&state, id).await?.url != url {
        let mut tx = crate::db::begin_write(&state.db).await?;
        sqlx::query("UPDATE indexer_definition_sources SET url = ?, refreshed_at = NULL, error = NULL WHERE id = ?")
            .bind(url)
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(source_taken)?;
        // Another link starts from an empty list.
        sqlx::query("DELETE FROM indexer_definitions WHERE source_id = ?")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        source::refresh_in_background(&state);
    }
    Ok(Json(definition_source(&state, id).await?))
}

/// Removes a source; its sites leave the catalog, those already added stay (admins).
#[utoipa::path(operation_id = "delete_definition_source", delete, path = "/indexers/sources/{id}", tag = "acquisition",
    params(("id" = i64, Path, description = "Source id")),
    responses((status = 204, description = "Removed"), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn delete_source(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    if source::remove(&state.db, id).await? {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError::NotFound)
    }
}

/// A site the catalog offers.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct CatalogEntry {
    pub id: String,
    pub name: String,
    pub description: String,
    pub language: String,
    /// `public`, `semi-private` or `private`.
    #[serde(rename = "type")]
    #[sqlx(rename = "type")]
    pub kind: String,
    /// Already added as an indexer.
    pub added: bool,
    /// Why it can't be added; none: it can.
    pub unsupported: Option<String>,
}

/// One site of the catalog, with the settings adding it asks for.
#[derive(Debug, Serialize, ToSchema)]
pub struct CatalogSite {
    #[serde(flatten)]
    pub entry: CatalogEntry,
    pub links: Vec<String>,
    pub settings: Vec<Setting>,
}

const CATALOG_COLUMNS: &str = "id, name, description, language, type, unsupported,
    EXISTS (SELECT 1 FROM indexers i WHERE i.kind = 'cardigann' AND i.definition_id = indexer_catalog.id) AS added";

/// The sites the definitions sources offer, each once (admins).
#[utoipa::path(operation_id = "list_indexer_catalog", get, path = "/indexers/catalog", tag = "acquisition",
    responses((status = 200, body = Vec<CatalogEntry>), (status = 403, body = crate::error::Problem)))]
pub async fn catalog(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<Vec<CatalogEntry>>, ApiError> {
    let entries = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {CATALOG_COLUMNS} FROM indexer_catalog ORDER BY name COLLATE NOCASE"
    )))
    .fetch_all(&state.db)
    .await?;
    Ok(Json(entries))
}

/// One catalog site, with its settings (admins).
#[utoipa::path(operation_id = "get_indexer_catalog_site", get, path = "/indexers/catalog/{id}", tag = "acquisition",
    params(("id" = String, Path, description = "Definition id")),
    responses((status = 200, body = CatalogSite), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn catalog_site(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<String>,
) -> Result<Json<CatalogSite>, ApiError> {
    let entry: CatalogEntry = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {CATALOG_COLUMNS} FROM indexer_catalog WHERE id = ?"
    )))
    .bind(&id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)?;
    let yaml: String = sqlx::query_scalar("SELECT yaml FROM indexer_catalog WHERE id = ?")
        .bind(&id)
        .fetch_one(&state.db)
        .await?;
    let definition =
        Definition::parse(&yaml).map_err(|e| ApiError::BadRequest(format!("{e:#}")))?;
    Ok(Json(CatalogSite {
        entry,
        links: definition.links,
        settings: definition.settings,
    }))
}

/// Refreshes the catalog from every definitions source now, in the background (admins).
#[utoipa::path(operation_id = "refresh_indexer_catalog", post, path = "/indexers/catalog/refresh", tag = "acquisition",
    responses((status = 202, description = "Refreshing"), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn refresh_catalog(
    State(state): State<AppState>,
    _: Admin,
) -> Result<StatusCode, ApiError> {
    let any: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM indexer_definition_sources)")
        .fetch_one(&state.db)
        .await?;
    if !any {
        return Err(ApiError::BadRequest(
            "add a definitions source first".into(),
        ));
    }
    source::refresh_in_background(&state);
    Ok(StatusCode::ACCEPTED)
}

#[cfg(test)]
mod tests {
    use super::serves;

    #[test]
    fn media_types_limit_typed_searches_only() {
        let music = vec!["album".to_owned()];
        assert!(serves(&[], Some("movie")));
        assert!(serves(&music, Some("album")));
        assert!(!serves(&music, Some("movie")));
        assert!(serves(&music, None));
    }
}
