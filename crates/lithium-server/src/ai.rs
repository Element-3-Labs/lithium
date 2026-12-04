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
) -> Result<Value, AiError> {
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
pub async fn test(client: &reqwest::Client, model: &Model) -> Result<(), AiError> {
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
    .map(|_| ())
}

async fn send(
    client: &reqwest::Client,
    model: &Model,
    system: &str,
    user: &str,
    schema: Option<&Value>,
) -> Result<Value, Failure> {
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
    let response = request.timeout(TIMEOUT).send().await.map_err(|e| {
        Failure::Other(if e.is_timeout() {
            "no answer within 60 seconds".into()
        } else if e.is_connect() {
            format!("can't reach {endpoint}")
        } else {
            e.to_string()
        })
    })?;
    let status = response.status();
    let body: Value = response.json().await.unwrap_or(Value::Null);
    if !status.is_success() {
        if status == reqwest::StatusCode::BAD_REQUEST && schema.is_some() {
            return Err(Failure::Format);
        }
        let message = body["error"]["message"]
            .as_str()
            .or_else(|| body["error"].as_str())
            .or_else(|| body["message"].as_str())
            .unwrap_or_else(|| status.canonical_reason().unwrap_or("error"));
        return Err(Failure::Other(format!("{} — {message}", status.as_u16())));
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
    json_in(text).ok_or_else(|| Failure::Other("the answer wasn't JSON".into()))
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
