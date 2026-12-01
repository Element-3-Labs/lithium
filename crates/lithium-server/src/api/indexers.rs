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
use crate::acquire::indexer::{self, Caps, IndexerKind, Release, SearchQuery};
use crate::auth::{CurrentUser, NOW};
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
    /// Minimum share ratio for downloads from this indexer; none uses the global setting.
    pub seed_ratio: Option<f64>,
    /// Minimum seeding time in minutes; none uses the global setting.
    pub seed_minutes: Option<i64>,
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
    /// When the server's own searches resume (after a rest or a spent budget); none: now.
    #[sqlx(skip)]
    pub resumes_at: Option<String>,
}

const COLUMNS: &str =
    "id, name, kind, url, api_key IS NOT NULL AS api_key_set, username, password IS NOT NULL AS password_set,
    cookie IS NOT NULL AS cookie_set, seed_ratio, seed_minutes, categories, enabled, priority, caps, last_error,
    last_checked_at, searches_per_hour";

/// Fills in when each indexer's background searches resume.
async fn with_resume(
    state: &AppState,
    mut indexers: Vec<Indexer>,
) -> Result<Vec<Indexer>, ApiError> {
    for indexer in &mut indexers {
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
    pub categories: Option<Vec<i64>>,
    pub enabled: Option<bool>,
    pub priority: Option<i64>,
    /// Searches the server may make on its own per rolling hour, 1 to 1000 (default 60).
    pub searches_per_hour: Option<i64>,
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

fn validate(input: &IndexerInput) -> Result<(), ApiError> {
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
    let indexer: Indexer = sqlx::query_as(&format!("SELECT {COLUMNS} FROM indexers WHERE id = ?"))
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError::NotFound)?;
    Ok(with_resume(state, vec![indexer]).await?.remove(0))
}

/// Fetches the indexer's capabilities and records the outcome.
async fn check(state: &AppState, id: i64) -> Result<TestResult, ApiError> {
    let auth = Auth::load(&state.db, id).await?.ok_or(ApiError::NotFound)?;
    let solver = access::solver(&state.db).await?;
    let params = [("t".to_owned(), "caps".to_owned())];
    let outcome = match indexer::fetch(
        &state.metadata.http.client,
        &auth,
        solver.as_deref(),
        &params,
    )
    .await
    {
        Ok(body) => indexer::parse_caps(&body),
        Err(e) => Err(e),
    };
    let (caps, error) = match outcome {
        Ok(caps) => (caps, None),
        Err(e) => (Caps::default(), Some(format!("{e:#}"))),
    };
    sqlx::query(&format!(
        "UPDATE indexers SET caps = CASE WHEN ?1 IS NULL THEN ?2 ELSE caps END, last_error = ?1, last_checked_at = {NOW}
         WHERE id = ?3"
    ))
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
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<Indexer>>, ApiError> {
    current.require_admin()?;
    let indexers = sqlx::query_as(&format!(
        "SELECT {COLUMNS} FROM indexers ORDER BY priority, name"
    ))
    .fetch_all(&state.db)
    .await?;
    Ok(Json(with_resume(&state, indexers).await?))
}

/// Adds an indexer and checks it.
#[utoipa::path(operation_id = "create_indexer", post, path = "/indexers", tag = "acquisition", request_body = IndexerInput,
    responses((status = 201, body = Indexer), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn create(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(input): ApiJson<IndexerInput>,
) -> Result<(StatusCode, Json<Indexer>), ApiError> {
    current.require_admin()?;
    validate(&input)?;
    let (Some(name), Some(kind), Some(url)) = (&input.name, input.kind, &input.url) else {
        return Err(ApiError::BadRequest(
            "name, kind and url are required".into(),
        ));
    };
    let id: i64 = sqlx::query_scalar(&format!(
        "INSERT INTO indexers (name, kind, url, api_key, username, password, cookie, seed_ratio, seed_minutes,
            categories, enabled, priority, searches_per_hour, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, {NOW}) RETURNING id"
    ))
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
    .fetch_one(&state.db)
    .await?;
    // Ids are reused: a new indexer doesn't inherit a removed one's rest.
    state.budgets.forget(id);
    check(&state, id).await?;
    Ok((StatusCode::CREATED, Json(find(&state, id).await?)))
}

/// Changes an indexer; a changed URL or key is checked again.
#[utoipa::path(operation_id = "update_indexer", patch, path = "/indexers/{id}", tag = "acquisition",
    params(("id" = i64, Path, description = "Indexer id")), request_body = IndexerInput,
    responses((status = 200, body = Indexer), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn update(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(input): ApiJson<IndexerInput>,
) -> Result<Json<Indexer>, ApiError> {
    current.require_admin()?;
    validate(&input)?;
    find(&state, id).await?;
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
            searches_per_hour = coalesce(?16, searches_per_hour)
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
    .execute(&state.db)
    .await?;
    let credentials =
        input.username.is_some() || input.password.is_some() || input.cookie.is_some();
    if input.url.is_some() || key.is_some() || input.kind.is_some() || credentials {
        // Another address or sign-in: the rest earned by the old one doesn't apply.
        state.budgets.forget(id);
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
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    current.require_admin()?;
    let deleted = sqlx::query("DELETE FROM indexers WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    if deleted.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    state.budgets.forget(id);
    Ok(StatusCode::NO_CONTENT)
}

/// Checks an indexer's capabilities now.
#[utoipa::path(operation_id = "test_indexer", post, path = "/indexers/{id}/test", tag = "acquisition",
    params(("id" = i64, Path, description = "Indexer id")),
    responses((status = 200, body = TestResult), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn test(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<TestResult>, ApiError> {
    current.require_admin()?;
    find(&state, id).await?;
    Ok(Json(check(&state, id).await?))
}

/// Searches every enabled indexer in parallel. Background searches skip indexers that are resting
/// or over their budget (see [`crate::acquire::budget`]); every search counts toward it.
pub async fn search_all(
    state: &AppState,
    query: &SearchQuery,
    origin: Origin,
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
    }
    let rows: Vec<Row> = sqlx::query_as(
        "SELECT id, name, kind, url, api_key, username, password, cookie, categories, caps, priority,
                searches_per_hour
         FROM indexers WHERE enabled ORDER BY priority, id",
    )
    .fetch_all(&state.db)
    .await?;
    let rows = rows
        .into_iter()
        .filter(|row| state.budgets.admit(row.id, row.searches_per_hour, origin));
    let solver = access::solver(&state.db).await?;
    let mut tasks = tokio::task::JoinSet::new();
    for row in rows {
        let client = state.metadata.http.client.clone();
        let params = indexer::params(query, &row.caps, &row.categories);
        let solver = solver.clone();
        tasks.spawn(async move {
            let result = async {
                let body = indexer::fetch(&client, &row.auth, solver.as_deref(), &params).await?;
                indexer::parse_feed(&body, row.id, &row.name, row.kind)
            }
            .await;
            (row.id, row.priority, result)
        });
    }
    let mut releases: Vec<(i64, Release)> = Vec::new();
    while let Some(done) = tasks.join_next().await {
        let Ok((id, priority, result)) = done else {
            continue;
        };
        let error = match result {
            Ok(found) => {
                state.budgets.record(id, Outcome::Ok);
                releases.extend(found.into_iter().map(|r| (priority, r)));
                None
            }
            Err(e) => {
                state.budgets.record(id, budget::outcome_of(&e));
                Some(format!("{e:#}"))
            }
        };
        sqlx::query(&format!(
            "UPDATE indexers SET last_error = ?, last_checked_at = {NOW} WHERE id = ?"
        ))
        .bind(error)
        .bind(id)
        .execute(&state.db)
        .await?;
    }
    // One entry per release: by info hash, else guid; the higher-priority indexer wins.
    releases.sort_by_key(|(priority, _)| *priority);
    let mut seen = std::collections::HashSet::new();
    let mut unique: Vec<Release> = releases
        .into_iter()
        .map(|(_, r)| r)
        .filter(|r| seen.insert(r.info_hash.clone().unwrap_or_else(|| r.guid.clone())))
        .collect();
    unique.sort_by_key(|r| std::cmp::Reverse(r.seeders.unwrap_or(0)));
    Ok(unique)
}

/// A release with the quality profile's decision on it, when one was asked for.
#[derive(Debug, Serialize, ToSchema)]
pub struct FoundRelease {
    #[serde(flatten)]
    pub release: Release,
    pub decision: Option<crate::acquire::decide::Decision>,
}

/// Judges releases with a profile: accepted first, best score first.
pub fn judge(
    releases: Vec<Release>,
    rules: Option<&crate::acquire::decide::ProfileRules>,
    runtime: i64,
) -> Vec<FoundRelease> {
    let mut found: Vec<FoundRelease> = releases
        .into_iter()
        .map(|release| FoundRelease {
            decision: rules.map(|r| crate::acquire::decide::evaluate(&release, r, runtime, None)),
            release,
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
    current: CurrentUser,
    ApiQuery(query): ApiQuery<SearchQuery>,
) -> Result<Json<Vec<FoundRelease>>, ApiError> {
    current.require_admin()?;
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
    let episodes = if query.kind.as_deref() == Some("show") && query.episode.is_none() {
        10
    } else {
        1
    };
    let runtime = query
        .runtime
        .unwrap_or(if query.kind.as_deref() == Some("show") {
            45 * episodes
        } else {
            110
        });
    let releases = search_all(&state, &query, Origin::Direct).await?;
    Ok(Json(judge(releases, rules.as_ref(), runtime)))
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
    current: CurrentUser,
) -> Result<Json<IndexerSettings>, ApiError> {
    current.require_admin()?;
    Ok(Json(IndexerSettings {
        solver_url: access::solver(&state.db).await?,
    }))
}

#[utoipa::path(operation_id = "update_indexer_settings", put, path = "/settings/indexers", tag = "settings", request_body = IndexerSettings,
    responses((status = 200, body = IndexerSettings), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn update_settings(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<IndexerSettings>,
) -> Result<Json<IndexerSettings>, ApiError> {
    current.require_admin()?;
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
    get_settings(State(state), current).await
}
