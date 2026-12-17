//! AI models: the server's, which admins set up (one may help matching, those marked for
//! everyone answer people's assistant), and each person's own (`/me/models`, only ever used for
//! them). Keys are sealed and never sent back.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::ai::{self, AiKind};
use crate::auth::{Admin, CurrentUser, NOW};
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::jobs::Control;
use crate::local_ai;
use crate::metadata::{SETTING_ASSISTANT_MODEL, SETTING_MATCHING_AI_MODEL, set_setting, setting};

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct AiModel {
    pub id: i64,
    pub name: String,
    pub kind: AiKind,
    pub endpoint: String,
    /// The model's id at the service (a deployment name on Azure).
    pub model: String,
    /// Whether an API key is saved (it's never sent back).
    pub key_set: bool,
    /// US dollars per million input tokens; none: unknown (free for a local model: 0).
    pub price_input: Option<f64>,
    /// US dollars per million output tokens.
    pub price_output: Option<f64>,
    /// Its calls this calendar month (UTC).
    #[sqlx(skip)]
    pub this_month: Spend,
    /// Its calls since it was added.
    #[sqlx(skip)]
    pub all_time: Spend,
    /// A server model people's assistant may use (a person's own: always false).
    pub for_everyone: bool,
    /// Whether it can call tools, which the assistant needs, as its last test found; none:
    /// untested.
    pub tools_ok: Option<bool>,
}

/// What a model's calls used, and cost when it has prices.
#[derive(Debug, Default, Serialize, ToSchema)]
pub struct Spend {
    pub calls: i64,
    pub input_tokens: i64,
    pub output_tokens: i64,
    /// US dollars; none without prices.
    pub cost: Option<f64>,
}

/// Fills in what each model spent.
async fn with_spend(state: &AppState, mut models: Vec<AiModel>) -> Result<Vec<AiModel>, ApiError> {
    let rows: Vec<(i64, bool, i64, i64, i64)> = sqlx::query_as(
        "SELECT model_id, month = strftime('%Y-%m', 'now'), calls, input_tokens, output_tokens FROM ai_usage",
    )
    .fetch_all(&state.db)
    .await?;
    for model in &mut models {
        for &(id, current, calls, input, output) in &rows {
            if id != model.id {
                continue;
            }
            let add = |spend: &mut Spend| {
                spend.calls += calls;
                spend.input_tokens += input;
                spend.output_tokens += output;
            };
            add(&mut model.all_time);
            if current {
                add(&mut model.this_month);
            }
        }
        let (input, output) = (model.price_input, model.price_output);
        for spend in [&mut model.this_month, &mut model.all_time] {
            spend.cost = cost(spend, input, output);
        }
    }
    Ok(models)
}

/// What tokens cost at these prices (per million); none without both prices.
fn cost(spend: &Spend, input: Option<f64>, output: Option<f64>) -> Option<f64> {
    Some((spend.input_tokens as f64 * input? + spend.output_tokens as f64 * output?) / 1_000_000.0)
}

const COLUMNS: &str =
    "id, name, kind, endpoint, model, api_key IS NOT NULL AS key_set, price_input, price_output,
     for_everyone, tools_ok";

/// Whose models a request reaches: the server's (admins), or a person's own.
#[derive(Debug, Clone, Copy)]
pub(crate) enum Owner {
    Server,
    /// A person's (`users.id`); `local_ok` when they're an admin, who may use the server's network.
    Person {
        id: i64,
        local_ok: bool,
    },
}

impl Owner {
    fn of(current: &CurrentUser) -> Self {
        Self::Person {
            id: current.user.id,
            local_ok: crate::library::is_admin(current),
        }
    }

    /// The `owner_id` value (`IS ?` matches NULL too).
    fn id(self) -> Option<i64> {
        match self {
            Self::Server => None,
            Self::Person { id, .. } => Some(id),
        }
    }

    /// A person (not an admin) may not point the server at its own network.
    pub(crate) async fn check_endpoint(self, endpoint: &str) -> Result<(), ApiError> {
        match self {
            Self::Person {
                local_ok: false, ..
            } if crate::notify::channels::on_own_network(endpoint).await => Err(
                ApiError::BadRequest(crate::notify::channels::OWN_NETWORK.into()),
            ),
            _ => Ok(()),
        }
    }
}

async fn found(state: &AppState, owner: Owner, id: i64) -> Result<AiModel, ApiError> {
    let model: AiModel = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM ai_models WHERE id = ? AND owner_id IS ?"
    )))
    .bind(id)
    .bind(owner.id())
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)?;
    Ok(with_spend(state, vec![model]).await?.remove(0))
}

/// An http(s) address without a trailing slash.
fn checked_endpoint(endpoint: &str) -> Result<String, ApiError> {
    let endpoint = endpoint.trim().trim_end_matches('/');
    match reqwest::Url::parse(endpoint) {
        Ok(url) if matches!(url.scheme(), "http" | "https") && url.host().is_some() => {
            Ok(endpoint.to_owned())
        }
        _ => Err(ApiError::BadRequest(
            "the address must start with http:// or https://".into(),
        )),
    }
}

fn required(value: &str, what: &str) -> Result<String, ApiError> {
    let value = value.trim();
    if value.is_empty() || value.len() > 200 {
        return Err(ApiError::BadRequest(format!(
            "{what} is required (200 characters at most)"
        )));
    }
    Ok(value.to_owned())
}

fn seal(state: &AppState, key: &str) -> Result<Option<String>, ApiError> {
    let key = key.trim();
    if key.is_empty() {
        return Ok(None);
    }
    Ok(Some(
        state
            .shares
            .secrets
            .seal(key)
            .map_err(anyhow::Error::from)?,
    ))
}

/// The server's AI models.
#[utoipa::path(get, path = "/models", operation_id = "list_ai_models", tag = "settings",
    responses((status = 200, body = Vec<AiModel>), (status = 403, body = crate::error::Problem)))]
pub async fn list(State(state): State<AppState>, _: Admin) -> Result<Json<Vec<AiModel>>, ApiError> {
    listed(&state, Owner::Server).await
}

async fn listed(state: &AppState, owner: Owner) -> Result<Json<Vec<AiModel>>, ApiError> {
    let models = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM ai_models WHERE owner_id IS ? ORDER BY name, id"
    )))
    .bind(owner.id())
    .fetch_all(&state.db)
    .await?;
    Ok(Json(with_spend(state, models).await?))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct AiModelInput {
    pub name: String,
    pub kind: AiKind,
    /// Default: the service's own address (required for Azure and other servers).
    pub endpoint: Option<String>,
    pub model: String,
    /// The API key; absent or empty keeps the saved one when changing a model.
    pub api_key: Option<String>,
    /// US dollars per million input tokens; none: unknown.
    pub price_input: Option<f64>,
    /// US dollars per million output tokens; none: unknown.
    pub price_output: Option<f64>,
    /// A server model people's assistant may use (ignored for a person's own).
    #[serde(default)]
    pub for_everyone: bool,
}

/// A price per million tokens: 0 to 10,000 dollars.
fn checked_price(price: Option<f64>) -> Result<Option<f64>, ApiError> {
    match price {
        Some(p) if !(0.0..=10_000.0).contains(&p) => Err(ApiError::BadRequest(
            "a price per million tokens is 0 to 10,000 dollars".into(),
        )),
        _ => Ok(price),
    }
}

/// The checked fields, and the sealed key when one was given.
async fn checked(
    state: &AppState,
    owner: Owner,
    body: &AiModelInput,
) -> Result<(String, String, String, Option<String>), ApiError> {
    if body.kind == AiKind::Local {
        return Err(ApiError::BadRequest(
            "a model on this server is added by downloading it".into(),
        ));
    }
    let name = required(&body.name, "a name")?;
    let model = required(&body.model, "the model")?;
    let endpoint = match body
        .endpoint
        .as_deref()
        .map(str::trim)
        .filter(|e| !e.is_empty())
    {
        Some(endpoint) => checked_endpoint(endpoint)?,
        None => body
            .kind
            .default_endpoint()
            .ok_or_else(|| ApiError::BadRequest("this service needs its address".into()))?
            .to_owned(),
    };
    owner.check_endpoint(&endpoint).await?;
    Ok((
        name,
        endpoint,
        model,
        seal(state, body.api_key.as_deref().unwrap_or(""))?,
    ))
}

/// Adds a model.
#[utoipa::path(post, path = "/models", operation_id = "create_ai_model", tag = "settings",
    request_body = AiModelInput,
    responses((status = 201, body = AiModel), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn create(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<AiModelInput>,
) -> Result<(StatusCode, Json<AiModel>), ApiError> {
    created(&state, Owner::Server, body).await
}

async fn created(
    state: &AppState,
    owner: Owner,
    body: AiModelInput,
) -> Result<(StatusCode, Json<AiModel>), ApiError> {
    let (name, endpoint, model, key) = checked(state, owner, &body).await?;
    if key.is_none() && body.kind.needs_key() {
        return Err(ApiError::BadRequest("this service needs an API key".into()));
    }
    let id: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO ai_models (name, kind, endpoint, model, api_key, price_input, price_output, owner_id,
           for_everyone, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, {NOW}) RETURNING id"
    )))
    .bind(name)
    .bind(body.kind)
    .bind(endpoint)
    .bind(model)
    .bind(key)
    .bind(checked_price(body.price_input)?)
    .bind(checked_price(body.price_output)?)
    .bind(owner.id())
    .bind(matches!(owner, Owner::Server) && body.for_everyone)
    .fetch_one(&state.db)
    .await?;
    Ok((StatusCode::CREATED, Json(found(state, owner, id).await?)))
}

/// Changes a model; without a new key, the saved one stays.
#[utoipa::path(put, path = "/models/{id}", operation_id = "update_ai_model", tag = "settings",
    params(("id" = i64, Path, description = "Model id")),
    request_body = AiModelInput,
    responses((status = 200, body = AiModel), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn update(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<AiModelInput>,
) -> Result<Json<AiModel>, ApiError> {
    updated(&state, Owner::Server, id, body).await
}

async fn updated(
    state: &AppState,
    owner: Owner,
    id: i64,
    body: AiModelInput,
) -> Result<Json<AiModel>, ApiError> {
    let before = found(state, owner, id).await?;
    if before.kind == AiKind::Local {
        // Its service, file and address are the server's: only its name and sharing change.
        sqlx::query(
            "UPDATE ai_models SET name = ?, price_input = ?, price_output = ?, for_everyone = ?
             WHERE id = ?",
        )
        .bind(required(&body.name, "a name")?)
        .bind(checked_price(body.price_input)?)
        .bind(checked_price(body.price_output)?)
        .bind(body.for_everyone)
        .bind(id)
        .execute(&state.db)
        .await?;
        return Ok(Json(found(state, owner, id).await?));
    }
    let (name, endpoint, model, key) = checked(state, owner, &body).await?;
    if key.is_none() && !before.key_set && body.kind.needs_key() {
        return Err(ApiError::BadRequest("this service needs an API key".into()));
    }
    // Another service or model can't be trusted to call tools until it's tested again.
    let same = before.kind == body.kind && before.endpoint == endpoint && before.model == model;
    sqlx::query(
        "UPDATE ai_models SET name = ?, kind = ?, endpoint = ?, model = ?, api_key = coalesce(?, api_key),
           price_input = ?, price_output = ?, for_everyone = ?,
           tools_ok = CASE WHEN ? THEN tools_ok END WHERE id = ?",
    )
    .bind(name)
    .bind(body.kind)
    .bind(endpoint)
    .bind(model)
    .bind(key)
    .bind(checked_price(body.price_input)?)
    .bind(checked_price(body.price_output)?)
    .bind(matches!(owner, Owner::Server) && body.for_everyone)
    .bind(same)
    .bind(id)
    .execute(&state.db)
    .await?;
    Ok(Json(found(state, owner, id).await?))
}

/// Removes a model; when it helped matching, none does anymore.
#[utoipa::path(delete, path = "/models/{id}", operation_id = "delete_ai_model", tag = "settings",
    params(("id" = i64, Path, description = "Model id")),
    responses((status = 204), (status = 404, body = crate::error::Problem)))]
pub async fn delete(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    deleted(&state, Owner::Server, id).await
}

async fn deleted(state: &AppState, owner: Owner, id: i64) -> Result<StatusCode, ApiError> {
    found(state, owner, id).await?;
    let file: Option<String> = sqlx::query_scalar("SELECT local_file FROM ai_models WHERE id = ?")
        .bind(id)
        .fetch_one(&state.db)
        .await?;
    if let Some(file) = file {
        state.metadata.local_ai.remove(&file).await?;
    }
    // Its spend goes with it (an id can come back for a new model); people who chose it go back to
    // the default (ON DELETE SET NULL).
    sqlx::query("DELETE FROM ai_usage WHERE model_id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    sqlx::query("DELETE FROM ai_models WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    for key in [SETTING_MATCHING_AI_MODEL, SETTING_ASSISTANT_MODEL] {
        if setting(&state.db, key).await?.as_deref() == Some(&id.to_string()) {
            set_setting(&state.db, key, None).await?;
        }
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Serialize, ToSchema)]
pub struct AiModelTest {
    pub ok: bool,
    /// Whether it called a tool when asked (the assistant needs it); none when it didn't answer.
    pub tools_ok: Option<bool>,
    /// Why it didn't answer, in the service's words.
    pub message: Option<String>,
}

/// Sends the model a tiny request.
#[utoipa::path(post, path = "/models/{id}/test", operation_id = "test_ai_model", tag = "settings",
    params(("id" = i64, Path, description = "Model id")),
    responses((status = 200, body = AiModelTest), (status = 404, body = crate::error::Problem)))]
pub async fn test(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<AiModelTest>, ApiError> {
    tested(&state, Owner::Server, id).await
}

async fn tested(state: &AppState, owner: Owner, id: i64) -> Result<Json<AiModelTest>, ApiError> {
    let before = found(state, owner, id).await?;
    owner.check_endpoint(&before.endpoint).await?;
    let model = ai::load(
        &state.db,
        &state.shares.secrets,
        &state.metadata.local_ai,
        id,
    )
    .await
    .map_err(|e| ApiError::BadRequest(e.to_string()))?
    .ok_or(ApiError::NotFound)?;
    let client = &state.metadata.http.client;
    let usage = match ai::test(client, &model).await {
        Ok(usage) => usage,
        Err(e) => {
            return Ok(Json(AiModelTest {
                ok: false,
                tools_ok: None,
                message: Some(e.0),
            }));
        }
    };
    ai::record(&state.db, id, usage).await?;
    // Then whether it can call tools, for the assistant.
    let tools_ok = match ai::calls_tools(client, &model).await {
        Ok((ok, usage)) => {
            ai::record(&state.db, id, usage).await?;
            ok
        }
        Err(_) => false,
    };
    sqlx::query("UPDATE ai_models SET tools_ok = ? WHERE id = ?")
        .bind(tools_ok)
        .bind(id)
        .execute(&state.db)
        .await?;
    Ok(Json(AiModelTest {
        ok: true,
        tools_ok: Some(tools_ok),
        message: None,
    }))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct CatalogQuery {
    pub kind: AiKind,
    /// Default: the service's own address.
    pub endpoint: Option<String>,
    /// A key being typed; without one, the saved key of `model_id`.
    pub api_key: Option<String>,
    pub model_id: Option<i64>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ModelCatalog {
    pub models: Vec<ai::Offered>,
    /// Why the service didn't list them, in its words.
    pub error: Option<String>,
}

/// The models a service offers, to choose from (admins). The key isn't saved.
#[utoipa::path(post, path = "/models/catalog", operation_id = "list_offered_ai_models", tag = "settings",
    request_body = CatalogQuery,
    responses((status = 200, body = ModelCatalog), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn catalog(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<CatalogQuery>,
) -> Result<Json<ModelCatalog>, ApiError> {
    cataloged(&state, Owner::Server, body).await
}

async fn cataloged(
    state: &AppState,
    owner: Owner,
    body: CatalogQuery,
) -> Result<Json<ModelCatalog>, ApiError> {
    let endpoint = match body
        .endpoint
        .as_deref()
        .map(str::trim)
        .filter(|e| !e.is_empty())
    {
        Some(endpoint) => checked_endpoint(endpoint)?,
        None => body
            .kind
            .default_endpoint()
            .ok_or_else(|| ApiError::BadRequest("this service needs its address".into()))?
            .to_owned(),
    };
    owner.check_endpoint(&endpoint).await?;
    let typed = body
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|k| !k.is_empty())
        .map(str::to_owned);
    let key = match (typed, body.model_id) {
        (Some(key), _) => Some(key),
        // Only one of the caller's own models' keys.
        (None, Some(id)) => ai::load(
            &state.db,
            &state.shares.secrets,
            &state.metadata.local_ai,
            found(state, owner, id).await?.id,
        )
        .await
        .map_err(|e| ApiError::BadRequest(e.to_string()))?
        .and_then(|m| m.key),
        (None, None) => None,
    };
    if key.is_none() && body.kind.needs_key() {
        return Ok(Json(ModelCatalog {
            models: Vec::new(),
            error: Some("enter the API key to see its models".into()),
        }));
    }
    let service = ai::Model {
        kind: body.kind,
        endpoint,
        model: String::new(),
        key,
    };
    Ok(Json(
        match ai::offered(&state.metadata.http.client, &service).await {
            Ok(models) => ModelCatalog {
                models,
                error: None,
            },
            Err(e) => ModelCatalog {
                models: Vec::new(),
                error: Some(e.0),
            },
        },
    ))
}

// ---- A person's own models ----

/// Your own AI models, for your assistant only.
#[utoipa::path(get, path = "/me/models", operation_id = "list_my_ai_models", tag = "me",
    responses((status = 200, body = Vec<AiModel>)))]
pub async fn list_mine(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<AiModel>>, ApiError> {
    listed(&state, Owner::of(&current)).await
}

/// Adds one of your own models. A person (not an admin) can't point it at the server's network.
#[utoipa::path(post, path = "/me/models", operation_id = "create_my_ai_model", tag = "me",
    request_body = AiModelInput,
    responses((status = 201, body = AiModel), (status = 400, body = crate::error::Problem)))]
pub async fn create_mine(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<AiModelInput>,
) -> Result<(StatusCode, Json<AiModel>), ApiError> {
    created(&state, Owner::of(&current), body).await
}

/// Changes one of your models; without a new key, the saved one stays.
#[utoipa::path(put, path = "/me/models/{id}", operation_id = "update_my_ai_model", tag = "me",
    params(("id" = i64, Path, description = "Model id")),
    request_body = AiModelInput,
    responses((status = 200, body = AiModel), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn update_mine(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<AiModelInput>,
) -> Result<Json<AiModel>, ApiError> {
    updated(&state, Owner::of(&current), id, body).await
}

/// Removes one of your models.
#[utoipa::path(delete, path = "/me/models/{id}", operation_id = "delete_my_ai_model", tag = "me",
    params(("id" = i64, Path, description = "Model id")),
    responses((status = 204), (status = 404, body = crate::error::Problem)))]
pub async fn delete_mine(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    deleted(&state, Owner::of(&current), id).await
}

/// Sends one of your models a tiny request, then checks it can call tools.
#[utoipa::path(post, path = "/me/models/{id}/test", operation_id = "test_my_ai_model", tag = "me",
    params(("id" = i64, Path, description = "Model id")),
    responses((status = 200, body = AiModelTest), (status = 404, body = crate::error::Problem)))]
pub async fn test_mine(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<AiModelTest>, ApiError> {
    tested(&state, Owner::of(&current), id).await
}

/// The models a service offers, to choose from. The key isn't saved.
#[utoipa::path(post, path = "/me/models/catalog", operation_id = "list_offered_ai_models_for_me", tag = "me",
    request_body = CatalogQuery,
    responses((status = 200, body = ModelCatalog), (status = 400, body = crate::error::Problem)))]
pub async fn catalog_mine(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<CatalogQuery>,
) -> Result<Json<ModelCatalog>, ApiError> {
    cataloged(&state, Owner::of(&current), body).await
}

// ---- Models this server runs itself ----

/// A model offered for download.
#[derive(Debug, Serialize, ToSchema)]
pub struct LocalCatalogModel {
    pub id: String,
    pub name: String,
    pub file: String,
    /// Bytes.
    pub size: u64,
    /// The machine's memory it needs, in GB.
    pub memory_gb: u64,
    pub good_for: String,
    /// Its AI model, once downloaded.
    pub model_id: Option<i64>,
}

/// What this server can run, what it has, and what it's downloading.
#[derive(Debug, Serialize, ToSchema)]
pub struct LocalModels {
    /// Whether local models run on this server's platform.
    pub supported: bool,
    /// The machine's memory, in bytes.
    pub memory_bytes: u64,
    /// Free space where models are kept, in bytes.
    pub free_bytes: Option<u64>,
    pub catalog: Vec<LocalCatalogModel>,
    pub downloads: Vec<local_ai::ModelDownload>,
    /// The AI model in memory now.
    pub loaded: Option<i64>,
}

/// The models this server can download and run, with its memory and free space.
#[utoipa::path(get, path = "/models/local", operation_id = "list_local_ai_models", tag = "settings",
    responses((status = 200, body = LocalModels), (status = 403, body = crate::error::Problem)))]
pub async fn local(State(state): State<AppState>, _: Admin) -> Result<Json<LocalModels>, ApiError> {
    let runner = &state.metadata.local_ai;
    let have: Vec<(i64, String, String)> =
        sqlx::query_as("SELECT id, local_file, model FROM ai_models WHERE kind = 'local'")
            .fetch_all(&state.db)
            .await?;
    let dir = state.data_dir.clone();
    let free_bytes = tokio::task::spawn_blocking(move || fs4::statvfs(dir))
        .await
        .ok()
        .and_then(Result::ok)
        .map(|s| s.available_space());
    let memory_bytes = tokio::task::spawn_blocking(|| {
        let mut system = sysinfo::System::new();
        system.refresh_memory();
        system.total_memory()
    })
    .await
    .unwrap_or_default();
    let loaded = runner.loaded().await;
    Ok(Json(LocalModels {
        supported: runner.supported(),
        memory_bytes,
        free_bytes,
        catalog: local_ai::CATALOG
            .iter()
            .map(|m| LocalCatalogModel {
                id: m.id.into(),
                name: m.name.into(),
                file: m.file.into(),
                size: m.size,
                memory_gb: m.memory_gb,
                good_for: m.good_for.into(),
                model_id: have
                    .iter()
                    .find(|(_, f, _)| f == m.file)
                    .map(|(id, ..)| *id),
            })
            .collect(),
        downloads: runner.downloads(),
        loaded: have
            .iter()
            .find(|(.., model)| loaded.as_ref() == Some(model))
            .map(|(id, ..)| *id),
    }))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct LocalDownloadInput {
    /// A model of the list, by id.
    pub catalog: Option<String>,
    /// Or a GGUF file's address on Hugging Face.
    pub url: Option<String>,
}

/// Downloads a model to run on this server; it's added to the AI models once in. Progress is in
/// `GET /models/local`; its job (`local-model:<file>`) is cancelled like any other.
#[utoipa::path(post, path = "/models/local", operation_id = "download_local_ai_model", tag = "settings",
    request_body = LocalDownloadInput,
    responses((status = 202, body = local_ai::ModelDownload), (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem), (status = 409, body = crate::error::Problem)))]
pub async fn download_local(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<LocalDownloadInput>,
) -> Result<(StatusCode, Json<local_ai::ModelDownload>), ApiError> {
    let runner = &state.metadata.local_ai;
    if !runner.supported() {
        return Err(ApiError::BadRequest(
            "Lithium can't run AI models on this server's platform yet".into(),
        ));
    }
    let wanted = runner
        .wanted(body.catalog.as_deref(), body.url.as_deref())
        .map_err(ApiError::BadRequest)?;
    let taken: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM ai_models WHERE local_file = ?)")
            .bind(&wanted.file)
            .fetch_one(&state.db)
            .await?;
    if taken || !runner.begin(&wanted) {
        return Err(ApiError::Conflict(format!(
            "{} is already downloaded or downloading",
            wanted.file
        )));
    }
    let started = runner
        .downloads()
        .into_iter()
        .find(|d| d.file == wanted.file)
        .expect("just begun");
    tokio::spawn(async move {
        let job = local_ai::job(&wanted.file);
        state.jobs.start(
            &job,
            &format!("Downloading {}", wanted.name),
            1,
            &[Control::Cancel],
        );
        let fetched = state
            .metadata
            .local_ai
            .fetch(&wanted, |done, total| {
                let shown = match total {
                    Some(total) => {
                        format!("{:.1} of {:.1} GB", done as f64 / 1e9, total as f64 / 1e9)
                    }
                    None => format!("{:.1} GB", done as f64 / 1e9),
                };
                let part = total.map_or(0.0, |total| done as f64 / total.max(1) as f64);
                state.jobs.step_part(&job, Some(shown), 1, part);
                !state.jobs.cancelled(&job)
            })
            .await;
        let added = match fetched {
            Ok(sha) => add_local(&state, &wanted, &sha).await,
            Err(e) => Err(e),
        };
        let runner = &state.metadata.local_ai;
        match added {
            Ok(()) => {
                state.jobs.finish(&job, "done");
                runner.end(&wanted.file, None);
            }
            Err(_) if state.jobs.cancelled(&job) => {
                state.jobs.finish(&job, "cancelled");
                runner.end(&wanted.file, None);
            }
            Err(e) => {
                tracing::warn!(file = wanted.file, "local AI model not downloaded: {e:#}");
                state.jobs.finish(&job, "failed");
                runner.end(&wanted.file, Some(format!("{e:#}")));
            }
        }
        state
            .events
            .publish("ai_models.changed", serde_json::json!({}));
    });
    Ok((StatusCode::ACCEPTED, Json(started)))
}

/// The downloaded file, as one of the server's AI models.
async fn add_local(state: &AppState, wanted: &local_ai::Wanted, sha: &str) -> anyhow::Result<()> {
    // The name llama-server knows it by: its file without the extension.
    let model = &wanted.file[..wanted.file.len() - ".gguf".len()];
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO ai_models (name, kind, endpoint, model, price_input, price_output, local_file,
           local_sha256, created_at)
         VALUES (?, 'local', '', ?, 0, 0, ?, ?, {NOW})"
    )))
    .bind(&wanted.name)
    .bind(model)
    .bind(&wanted.file)
    .bind(sha)
    .execute(&state.db)
    .await?;
    Ok(())
}

/// Forgets a download that failed.
#[utoipa::path(delete, path = "/models/local/downloads/{file}", operation_id = "dismiss_local_ai_download", tag = "settings",
    params(("file" = String, Path, description = "The model's file")),
    responses((status = 204), (status = 403, body = crate::error::Problem)))]
pub async fn dismiss_local(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(file): ApiPath<String>,
) -> Result<StatusCode, ApiError> {
    state.metadata.local_ai.dismiss(&file);
    Ok(StatusCode::NO_CONTENT)
}
