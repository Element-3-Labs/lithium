//! AI models, for admins: the services a server can ask (their key sealed, never sent back),
//! a test, and which one helps matching.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::ai::{self, AiKind};
use crate::auth::{CurrentUser, NOW};
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::metadata::{SETTING_MATCHING_AI_MODEL, set_setting, setting};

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
    "id, name, kind, endpoint, model, api_key IS NOT NULL AS key_set, price_input, price_output";

async fn found(state: &AppState, id: i64) -> Result<AiModel, ApiError> {
    let model: AiModel = sqlx::query_as(&format!("SELECT {COLUMNS} FROM ai_models WHERE id = ?"))
        .bind(id)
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
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<AiModel>>, ApiError> {
    current.require_admin()?;
    let models = sqlx::query_as(&format!(
        "SELECT {COLUMNS} FROM ai_models ORDER BY name, id"
    ))
    .fetch_all(&state.db)
    .await?;
    Ok(Json(with_spend(&state, models).await?))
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
fn checked(
    state: &AppState,
    body: &AiModelInput,
) -> Result<(String, String, String, Option<String>), ApiError> {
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
    current: CurrentUser,
    ApiJson(body): ApiJson<AiModelInput>,
) -> Result<(StatusCode, Json<AiModel>), ApiError> {
    current.require_admin()?;
    let (name, endpoint, model, key) = checked(&state, &body)?;
    if key.is_none() && body.kind.needs_key() {
        return Err(ApiError::BadRequest("this service needs an API key".into()));
    }
    let id: i64 = sqlx::query_scalar(&format!(
        "INSERT INTO ai_models (name, kind, endpoint, model, api_key, price_input, price_output, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, {NOW}) RETURNING id"
    ))
    .bind(name)
    .bind(body.kind)
    .bind(endpoint)
    .bind(model)
    .bind(key)
    .bind(checked_price(body.price_input)?)
    .bind(checked_price(body.price_output)?)
    .fetch_one(&state.db)
    .await?;
    Ok((StatusCode::CREATED, Json(found(&state, id).await?)))
}

/// Changes a model; without a new key, the saved one stays.
#[utoipa::path(put, path = "/models/{id}", operation_id = "update_ai_model", tag = "settings",
    params(("id" = i64, Path, description = "Model id")),
    request_body = AiModelInput,
    responses((status = 200, body = AiModel), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn update(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<AiModelInput>,
) -> Result<Json<AiModel>, ApiError> {
    current.require_admin()?;
    let before = found(&state, id).await?;
    let (name, endpoint, model, key) = checked(&state, &body)?;
    if key.is_none() && !before.key_set && body.kind.needs_key() {
        return Err(ApiError::BadRequest("this service needs an API key".into()));
    }
    sqlx::query(
        "UPDATE ai_models SET name = ?, kind = ?, endpoint = ?, model = ?, api_key = coalesce(?, api_key),
           price_input = ?, price_output = ? WHERE id = ?",
    )
    .bind(name)
    .bind(body.kind)
    .bind(endpoint)
    .bind(model)
    .bind(key)
    .bind(checked_price(body.price_input)?)
    .bind(checked_price(body.price_output)?)
    .bind(id)
    .execute(&state.db)
    .await?;
    Ok(Json(found(&state, id).await?))
}

/// Removes a model; when it helped matching, none does anymore.
#[utoipa::path(delete, path = "/models/{id}", operation_id = "delete_ai_model", tag = "settings",
    params(("id" = i64, Path, description = "Model id")),
    responses((status = 204), (status = 404, body = crate::error::Problem)))]
pub async fn delete(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    current.require_admin()?;
    // Its spend goes with it (an id can come back for a new model).
    sqlx::query("DELETE FROM ai_usage WHERE model_id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    let gone = sqlx::query("DELETE FROM ai_models WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?
        .rows_affected();
    if gone == 0 {
        return Err(ApiError::NotFound);
    }
    if setting(&state.db, SETTING_MATCHING_AI_MODEL)
        .await?
        .as_deref()
        == Some(&id.to_string())
    {
        set_setting(&state.db, SETTING_MATCHING_AI_MODEL, None).await?;
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Serialize, ToSchema)]
pub struct AiModelTest {
    pub ok: bool,
    /// Why it didn't answer, in the service's words.
    pub message: Option<String>,
}

/// Sends the model a tiny request.
#[utoipa::path(post, path = "/models/{id}/test", operation_id = "test_ai_model", tag = "settings",
    params(("id" = i64, Path, description = "Model id")),
    responses((status = 200, body = AiModelTest), (status = 404, body = crate::error::Problem)))]
pub async fn test(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<AiModelTest>, ApiError> {
    current.require_admin()?;
    let model = ai::load(&state.db, &state.shares.secrets, id)
        .await
        .map_err(|e| ApiError::BadRequest(e.to_string()))?
        .ok_or(ApiError::NotFound)?;
    Ok(Json(
        match ai::test(&state.metadata.http.client, &model).await {
            Ok(usage) => {
                ai::record(&state.db, id, usage).await?;
                AiModelTest {
                    ok: true,
                    message: None,
                }
            }
            Err(e) => AiModelTest {
                ok: false,
                message: Some(e.0),
            },
        },
    ))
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
    current: CurrentUser,
    ApiJson(body): ApiJson<CatalogQuery>,
) -> Result<Json<ModelCatalog>, ApiError> {
    current.require_admin()?;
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
    let typed = body
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|k| !k.is_empty())
        .map(str::to_owned);
    let key = match (typed, body.model_id) {
        (Some(key), _) => Some(key),
        (None, Some(id)) => ai::load(&state.db, &state.shares.secrets, id)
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
