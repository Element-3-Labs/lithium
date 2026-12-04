//! AI models: asking one for a small JSON answer. Services speak one of three protocols:
//! Anthropic's Messages API, OpenAI's chat completions (OpenAI, Gemini, Mistral, OpenRouter,
//! Ollama, LM Studio and compatible servers) and Azure OpenAI's flavour of it.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use utoipa::ToSchema;

/// The service a model runs on: it sets the protocol, the default address and whether a key is
/// needed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "snake_case")]
#[sqlx(rename_all = "snake_case", type_name = "TEXT")]
pub enum AiKind {
    Anthropic,
    Openai,
    Gemini,
    Mistral,
    Openrouter,
    Ollama,
    Lmstudio,
    Azure,
    OpenaiCompatible,
}

impl AiKind {
    /// Where the service answers; none for Azure and other servers, whose address is the person's.
    pub fn default_endpoint(self) -> Option<&'static str> {
        match self {
            Self::Anthropic => Some("https://api.anthropic.com"),
            Self::Openai => Some("https://api.openai.com/v1"),
            Self::Gemini => Some("https://generativelanguage.googleapis.com/v1beta/openai"),
            Self::Mistral => Some("https://api.mistral.ai/v1"),
            Self::Openrouter => Some("https://openrouter.ai/api/v1"),
            Self::Ollama => Some("http://localhost:11434/v1"),
            Self::Lmstudio => Some("http://localhost:1234/v1"),
            Self::Azure | Self::OpenaiCompatible => None,
        }
    }

    /// Hosted services refuse requests without a key; local servers usually take none.
    pub fn needs_key(self) -> bool {
        !matches!(self, Self::Ollama | Self::Lmstudio | Self::OpenaiCompatible)
    }
}

/// A model as it's called: its key opened.
#[derive(Debug, Clone)]
pub struct Model {
    pub kind: AiKind,
    pub endpoint: String,
    pub model: String,
    pub key: Option<String>,
}

/// Model `id` with its key opened; `None` when there's no such model. An error when its key can't
/// be opened anymore (the secrets key was replaced).
pub async fn load(
    db: &sqlx::SqlitePool,
    secrets: &crate::share::secrets::Secrets,
    id: i64,
) -> anyhow::Result<Option<Model>> {
    let row: Option<(AiKind, String, String, Option<String>)> =
        sqlx::query_as("SELECT kind, endpoint, model, api_key FROM ai_models WHERE id = ?")
            .bind(id)
            .fetch_optional(db)
            .await?;
    let Some((kind, endpoint, model, key)) = row else {
        return Ok(None);
    };
    let key = key
        .map(|sealed| secrets.open(&sealed))
        .transpose()
        .map_err(|_| anyhow::anyhow!("the saved key can't be read anymore: enter it again"))?;
    Ok(Some(Model {
        kind,
        endpoint,
        model,
        key,
    }))
}

/// The tokens a call used, as the service reported them.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Usage {
    pub input: i64,
    pub output: i64,
}

/// Adds a call's tokens to model `id`'s count for this month.
pub async fn record(db: &sqlx::SqlitePool, id: i64, usage: Usage) -> anyhow::Result<()> {
    sqlx::query(
        "INSERT INTO ai_usage (model_id, month, calls, input_tokens, output_tokens)
         SELECT id, strftime('%Y-%m', 'now'), 1, ?2, ?3 FROM ai_models WHERE id = ?1
         ON CONFLICT (model_id, month) DO UPDATE SET calls = calls + 1,
           input_tokens = input_tokens + excluded.input_tokens,
           output_tokens = output_tokens + excluded.output_tokens",
    )
    .bind(id)
    .bind(usage.input)
    .bind(usage.output)
    .execute(db)
    .await?;
    Ok(())
}

/// Why a model gave no usable answer, in the service's words where it gave some (never the key).
#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub struct AiError(pub String);

/// How long a model may think: local models on modest hardware are slow.
const TIMEOUT: Duration = Duration::from_secs(60);
const ANTHROPIC_VERSION: &str = "2026-10-21";
const AZURE_API_VERSION: &str = "2024-10-21";

enum Failure {
    /// A 400 to a request asking for structured output: an older model or server; asked again
    /// without it.
    Format,
    Other(String),
}

/// Asks `model` for a JSON object of `schema` (an object schema with `required` fields and no
/// others). Structured output first; when the service refuses it, the schema goes in the prompt.
pub async fn ask(
    client: &reqwest::Client,
    model: &Model,
    system: &str,
    user: &str,
    schema: &Value,
) -> Result<(Value, Usage), AiError> {
    let scrub = |message: String| match model.key.as_deref().filter(|k| !k.is_empty()) {
        Some(key) => AiError(message.replace(key, "…")),
        None => AiError(message),
    };
    match send(client, model, system, user, Some(schema)).await {
        Ok(value) => return Ok(value),
        Err(Failure::Other(message)) => return Err(scrub(message)),
        Err(Failure::Format) => {}
    }
    let system = format!(
        "{system}\nAnswer with only a JSON object that matches this JSON schema, and nothing else: {schema}"
    );
    match send(client, model, &system, user, None).await {
        Ok(value) => Ok(value),
        Err(Failure::Other(message)) => Err(scrub(message)),
        Err(Failure::Format) => Err(AiError("the service refused the request".into())),
    }
}

/// Checks the model answers: a tiny request.
pub async fn test(client: &reqwest::Client, model: &Model) -> Result<Usage, AiError> {
    let schema = json!({
        "type": "object",
        "properties": { "ok": { "type": "boolean" } },
        "required": ["ok"],
        "additionalProperties": false,
    });
    ask(
        client,
        model,
        "You check that you can answer.",
        "Answer with ok: true.",
        &schema,
    )
    .await
    .map(|(_, usage)| usage)
}

async fn send(
    client: &reqwest::Client,
    model: &Model,
    system: &str,
    user: &str,
    schema: Option<&Value>,
) -> Result<(Value, Usage), Failure> {
    let endpoint = model.endpoint.trim_end_matches('/');
    let key = model.key.as_deref().unwrap_or_default();
    let request = match model.kind {
        AiKind::Anthropic => {
            let mut body = json!({
                "model": model.model,
                "max_tokens": 4096,
                "system": system,
                "messages": [{ "role": "user", "content": user }],
            });
            if let Some(schema) = schema {
                // A short task: little thinking, and an answer that fits the schema.
                body["output_config"] = json!({
                    "effort": "low",
                    "format": { "type": "json_schema", "schema": schema },
                });
            }
            client
                .post(format!("{endpoint}/v1/messages"))
                .header("x-api-key", key)
                .header("anthropic-version", ANTHROPIC_VERSION)
                .json(&body)
        }
        AiKind::Azure => client
            .post(format!(
                "{endpoint}/openai/deployments/{}/chat/completions",
                model.model
            ))
            .query(&[("api-version", AZURE_API_VERSION)])
            .header("api-key", key)
            .json(&chat(model, system, user, schema)),
        _ => {
            let request = client
                .post(format!("{endpoint}/chat/completions"))
                .json(&chat(model, system, user, schema));
            if key.is_empty() {
                request
            } else {
                request.bearer_auth(key)
            }
        }
    };
    let (status, body) = call(request, endpoint).await.map_err(Failure::Other)?;
    if !status.is_success() {
        if status == reqwest::StatusCode::BAD_REQUEST && schema.is_some() {
            return Err(Failure::Format);
        }
        return Err(Failure::Other(service_error(status, &body)));
    }
    let text = match model.kind {
        AiKind::Anthropic => {
            match body["stop_reason"].as_str() {
                Some("refusal") => return Err(Failure::Other("the model declined".into())),
                Some("max_tokens") => {
                    return Err(Failure::Other("the answer was cut short".into()));
                }
                _ => {}
            }
            body["content"]
                .as_array()
                .and_then(|blocks| blocks.iter().find(|b| b["type"] == "text"))
                .and_then(|b| b["text"].as_str())
        }
        _ => body["choices"][0]["message"]["content"].as_str(),
    };
    let text = text.ok_or_else(|| Failure::Other("the answer had no text".into()))?;
    let value = json_in(text).ok_or_else(|| Failure::Other("the answer wasn't JSON".into()))?;
    // Anthropic says input and output tokens; OpenAI-style services, prompt and completion.
    let tokens = |a: &str, b: &str| {
        body["usage"][a]
            .as_i64()
            .or_else(|| body["usage"][b].as_i64())
            .unwrap_or(0)
    };
    let usage = Usage {
        input: tokens("input_tokens", "prompt_tokens"),
        output: tokens("output_tokens", "completion_tokens"),
    };
    Ok((value, usage))
}

/// Sends `request` and reads its JSON body (null when it has none); a request that gets no
/// answer is said plainly.
async fn call(
    request: reqwest::RequestBuilder,
    endpoint: &str,
) -> Result<(reqwest::StatusCode, Value), String> {
    let response = request.timeout(TIMEOUT).send().await.map_err(|e| {
        if e.is_timeout() {
            "no answer within 60 seconds".to_owned()
        } else if e.is_connect() {
            format!("can't reach {endpoint}")
        } else {
            e.to_string()
        }
    })?;
    let status = response.status();
    Ok((status, response.json().await.unwrap_or(Value::Null)))
}

/// A service's error in its own words, with its status.
fn service_error(status: reqwest::StatusCode, body: &Value) -> String {
    let message = body["error"]["message"]
        .as_str()
        .or_else(|| body["error"].as_str())
        .or_else(|| body["message"].as_str())
        .unwrap_or_else(|| status.canonical_reason().unwrap_or("error"));
    format!("{} — {message}", status.as_u16())
}

/// A model a service offers: its id, and the name it shows.
#[derive(Debug, Clone, Serialize, ToSchema, PartialEq)]
pub struct Offered {
    pub id: String,
    pub name: String,
}

/// The models `service` offers (its `model` field unused), newest first where the service says.
/// Only models that chat: embeddings, speech, images and moderation are left out.
pub async fn offered(client: &reqwest::Client, service: &Model) -> Result<Vec<Offered>, AiError> {
    let endpoint = service.endpoint.trim_end_matches('/');
    let key = service.key.as_deref().unwrap_or_default();
    let request = match service.kind {
        AiKind::Azure => {
            return Err(AiError(
                "Azure lists its deployments in its portal: enter yours by hand".into(),
            ));
        }
        AiKind::Anthropic => client
            .get(format!("{endpoint}/v1/models"))
            .query(&[("limit", "100")])
            .header("x-api-key", key)
            .header("anthropic-version", ANTHROPIC_VERSION),
        _ if key.is_empty() => client.get(format!("{endpoint}/models")),
        _ => client.get(format!("{endpoint}/models")).bearer_auth(key),
    };
    let scrub = |message: String| match service.key.as_deref().filter(|k| !k.is_empty()) {
        Some(key) => AiError(message.replace(key, "…")),
        None => AiError(message),
    };
    let (status, body) = call(request, endpoint).await.map_err(scrub)?;
    if !status.is_success() {
        return Err(scrub(service_error(status, &body)));
    }
    let not_chat = [
        "embed",
        "tts",
        "whisper",
        "dall-e",
        "moderation",
        "transcribe",
        "realtime",
        "image",
        "audio",
        "rerank",
    ];
    let mut models: Vec<Offered> = body["data"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|m| {
            // Gemini names them "models/gemini-…"; its chat endpoint takes the bare id.
            let id = m["id"].as_str()?.trim_start_matches("models/").to_owned();
            let name = m["display_name"]
                .as_str()
                .or_else(|| m["name"].as_str())
                .unwrap_or(&id)
                .to_owned();
            Some(Offered { id, name })
        })
        .filter(|m| {
            !not_chat
                .iter()
                .any(|word| m.id.to_lowercase().contains(word))
        })
        .collect();
    if service.kind != AiKind::Anthropic {
        models.sort_by(|a, b| a.id.cmp(&b.id));
    }
    models.dedup_by(|a, b| a.id == b.id);
    Ok(models)
}

/// An OpenAI-style chat request, with structured output when `schema` is given.
fn chat(model: &Model, system: &str, user: &str, schema: Option<&Value>) -> Value {
    let mut body = json!({
        "model": model.model,
        "messages": [
            { "role": "system", "content": system },
            { "role": "user", "content": user },
        ],
    });
    if let Some(schema) = schema {
        body["response_format"] = json!({
            "type": "json_schema",
            "json_schema": { "name": "answer", "schema": schema, "strict": true },
        });
    }
    body
}

/// The JSON object in a model's text: as is, or inside a code fence or some words.
fn json_in(text: &str) -> Option<Value> {
    let start = text.find('{')?;
    let end = text.rfind('}')?;
    serde_json::from_str::<Value>(text.get(start..=end)?)
        .ok()
        .filter(Value::is_object)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_json_in_an_answer() {
        assert_eq!(
            json_in(r#"{"title":"Dune"}"#),
            Some(json!({ "title": "Dune" }))
        );
        assert_eq!(
            json_in("Sure:\n```json\n{\"title\": \"Dune\", \"year\": 2021}\n```"),
            Some(json!({ "title": "Dune", "year": 2021 }))
        );
        assert_eq!(json_in("I don't know."), None);
        assert_eq!(json_in("{not json}"), None);
    }

    #[test]
    fn hosted_services_need_a_key_and_have_an_address() {
        assert!(AiKind::Anthropic.needs_key());
        assert!(AiKind::Azure.needs_key());
        assert!(!AiKind::Ollama.needs_key());
        assert_eq!(
            AiKind::Ollama.default_endpoint(),
            Some("http://localhost:11434/v1")
        );
        assert_eq!(AiKind::Azure.default_endpoint(), None);
    }
}
