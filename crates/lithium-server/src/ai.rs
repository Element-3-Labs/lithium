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
    /// A model this server downloaded and runs itself (`local_ai`).
    Local,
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
            Self::Azure | Self::OpenaiCompatible | Self::Local => None,
        }
    }

    /// Hosted services refuse requests without a key; local servers usually take none.
    pub fn needs_key(self) -> bool {
        !matches!(
            self,
            Self::Ollama | Self::Lmstudio | Self::OpenaiCompatible | Self::Local
        )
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
/// be opened anymore (the secrets key was replaced). A local model is loaded first (`local`).
pub async fn load(
    db: &sqlx::SqlitePool,
    secrets: &crate::share::secrets::Secrets,
    local: &crate::local_ai::Runner,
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
    if kind == AiKind::Local {
        let (endpoint, key) = local.endpoint(&model).await?;
        return Ok(Some(Model {
            kind,
            endpoint,
            model,
            key: Some(key),
        }));
    }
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

/// Whether the model calls a tool when asked to: the assistant can't work without it.
pub async fn calls_tools(
    client: &reqwest::Client,
    model: &Model,
) -> Result<(bool, Usage), AiError> {
    let tool = ToolDef {
        name: "ok".into(),
        description: "Says the check passed.".into(),
        schema: json!({ "type": "object", "properties": {}, "required": [] }),
    };
    let (reply, usage) = chat(
        client,
        model,
        "You check that you can call tools.",
        &[Turn::User("Call the ok tool.".into())],
        &[tool],
    )
    .await?;
    Ok((reply.calls.iter().any(|c| c.name == "ok"), usage))
}

async fn send(
    client: &reqwest::Client,
    model: &Model,
    system: &str,
    user: &str,
    schema: Option<&Value>,
) -> Result<(Value, Usage), Failure> {
    let body = match model.kind {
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
            body
        }
        _ => chat_body(model, system, user, schema),
    };
    let endpoint = model.endpoint.trim_end_matches('/');
    let request = post(client, model, &body);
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
    Ok((value, usage_of(&body)))
}

/// A request to the model's chat endpoint with `body` (Anthropic's or OpenAI's shape), its key set.
fn post(client: &reqwest::Client, model: &Model, body: &Value) -> reqwest::RequestBuilder {
    let endpoint = model.endpoint.trim_end_matches('/');
    let key = model.key.as_deref().unwrap_or_default();
    match model.kind {
        AiKind::Anthropic => client
            .post(format!("{endpoint}/v1/messages"))
            .header("x-api-key", key)
            .header("anthropic-version", ANTHROPIC_VERSION)
            .json(body),
        AiKind::Azure => client
            .post(format!(
                "{endpoint}/openai/deployments/{}/chat/completions",
                model.model
            ))
            .query(&[("api-version", AZURE_API_VERSION)])
            .header("api-key", key)
            .json(body),
        _ => {
            let request = client
                .post(format!("{endpoint}/chat/completions"))
                .json(body);
            if key.is_empty() {
                request
            } else {
                request.bearer_auth(key)
            }
        }
    }
}

/// The tokens an answer says it used: Anthropic says input and output, OpenAI-style services
/// prompt and completion.
fn usage_of(body: &Value) -> Usage {
    let tokens = |a: &str, b: &str| {
        body["usage"][a]
            .as_i64()
            .or_else(|| body["usage"][b].as_i64())
            .unwrap_or(0)
    };
    Usage {
        input: tokens("input_tokens", "prompt_tokens"),
        output: tokens("output_tokens", "completion_tokens"),
    }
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

/// A tool a model may call: its name, what it does, and its arguments' JSON schema (an object).
#[derive(Debug, Clone)]
pub struct ToolDef {
    pub name: String,
    pub description: String,
    pub schema: Value,
}

/// A call the model made: the service's id for it, the tool, and its arguments.
#[derive(Debug, Clone, PartialEq)]
pub struct ToolCall {
    pub id: String,
    pub name: String,
    pub args: Value,
}

/// One turn of a conversation with tools.
#[derive(Debug, Clone)]
pub enum Turn {
    User(String),
    /// What the model said before (its words, and the tools it called).
    Model {
        text: Option<String>,
        calls: Vec<ToolCall>,
    },
    /// What the tools answered: each call's id and the answer's text.
    Results(Vec<(String, String)>),
}

/// A model's answer: its words, and the tools it wants called (none: it's done).
#[derive(Debug, Clone, PartialEq)]
pub struct Reply {
    pub text: Option<String>,
    pub calls: Vec<ToolCall>,
}

/// One step of a conversation where the model may call `tools`: Anthropic's tool use, or
/// OpenAI's function calling (every other service).
pub async fn chat(
    client: &reqwest::Client,
    model: &Model,
    system: &str,
    turns: &[Turn],
    tools: &[ToolDef],
) -> Result<(Reply, Usage), AiError> {
    let scrub = |message: String| match model.key.as_deref().filter(|k| !k.is_empty()) {
        Some(key) => AiError(message.replace(key, "…")),
        None => AiError(message),
    };
    let body = match model.kind {
        AiKind::Anthropic => anthropic_chat(model, system, turns, tools),
        _ => openai_chat(model, system, turns, tools),
    };
    let endpoint = model.endpoint.trim_end_matches('/');
    let (status, body) = call(post(client, model, &body), endpoint)
        .await
        .map_err(scrub)?;
    if !status.is_success() {
        return Err(scrub(service_error(status, &body)));
    }
    let reply = match model.kind {
        AiKind::Anthropic => anthropic_reply(&body),
        _ => openai_reply(&body),
    }
    .map_err(AiError)?;
    Ok((reply, usage_of(&body)))
}

fn anthropic_chat(model: &Model, system: &str, turns: &[Turn], tools: &[ToolDef]) -> Value {
    let messages: Vec<Value> = turns
        .iter()
        .map(|turn| match turn {
            Turn::User(text) => json!({ "role": "user", "content": text }),
            Turn::Model { text, calls } => {
                let mut content: Vec<Value> = text
                    .iter()
                    .filter(|t| !t.is_empty())
                    .map(|t| json!({ "type": "text", "text": t }))
                    .collect();
                content.extend(calls.iter().map(
                    |c| json!({ "type": "tool_use", "id": c.id, "name": c.name, "input": c.args }),
                ));
                json!({ "role": "assistant", "content": content })
            }
            Turn::Results(results) => json!({
                "role": "user",
                "content": results.iter().map(|(id, text)| json!({
                    "type": "tool_result", "tool_use_id": id, "content": text,
                })).collect::<Vec<_>>(),
            }),
        })
        .collect();
    json!({
        "model": model.model,
        "max_tokens": 4096,
        "system": system,
        "messages": messages,
        "tools": tools.iter().map(|t| json!({
            "name": t.name, "description": t.description, "input_schema": t.schema,
        })).collect::<Vec<_>>(),
    })
}

fn anthropic_reply(body: &Value) -> Result<Reply, String> {
    match body["stop_reason"].as_str() {
        Some("refusal") => return Err("the model declined".into()),
        Some("max_tokens") => return Err("the answer was cut short".into()),
        _ => {}
    }
    let blocks = body["content"]
        .as_array()
        .ok_or("the answer had no content")?;
    let text: Vec<&str> = blocks
        .iter()
        .filter(|b| b["type"] == "text")
        .filter_map(|b| b["text"].as_str())
        .collect();
    let calls = blocks
        .iter()
        .filter(|b| b["type"] == "tool_use")
        .map(|b| ToolCall {
            id: b["id"].as_str().unwrap_or_default().to_owned(),
            name: b["name"].as_str().unwrap_or_default().to_owned(),
            args: b["input"].clone(),
        })
        .collect();
    Ok(Reply {
        text: Some(text.join("\n")).filter(|t| !t.trim().is_empty()),
        calls,
    })
}

fn openai_chat(model: &Model, system: &str, turns: &[Turn], tools: &[ToolDef]) -> Value {
    let mut messages = vec![json!({ "role": "system", "content": system })];
    for turn in turns {
        match turn {
            Turn::User(text) => messages.push(json!({ "role": "user", "content": text })),
            Turn::Model { text, calls } => {
                let mut message = json!({ "role": "assistant", "content": text });
                if !calls.is_empty() {
                    message["tool_calls"] = calls
                        .iter()
                        .map(|c| {
                            json!({
                                "id": c.id, "type": "function",
                                "function": { "name": c.name, "arguments": c.args.to_string() },
                            })
                        })
                        .collect();
                }
                messages.push(message);
            }
            Turn::Results(results) => {
                messages.extend(results.iter().map(
                    |(id, text)| json!({ "role": "tool", "tool_call_id": id, "content": text }),
                ))
            }
        }
    }
    json!({
        "model": model.model,
        "messages": messages,
        "tools": tools.iter().map(|t| json!({
            "type": "function",
            "function": { "name": t.name, "description": t.description, "parameters": t.schema },
        })).collect::<Vec<_>>(),
    })
}

fn openai_reply(body: &Value) -> Result<Reply, String> {
    let message = &body["choices"][0]["message"];
    if message.is_null() {
        return Err("the answer had no message".into());
    }
    if body["choices"][0]["finish_reason"] == "length" {
        return Err("the answer was cut short".into());
    }
    let calls = message["tool_calls"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
        .map(|(i, c)| {
            let function = &c["function"];
            // Arguments come as a JSON string; some local servers send the object itself.
            let args = match &function["arguments"] {
                Value::String(text) => serde_json::from_str(text).unwrap_or(Value::Null),
                other => other.clone(),
            };
            ToolCall {
                id: c["id"]
                    .as_str()
                    .map_or_else(|| format!("call_{i}"), str::to_owned),
                name: function["name"].as_str().unwrap_or_default().to_owned(),
                args,
            }
        })
        .collect();
    Ok(Reply {
        text: message["content"]
            .as_str()
            .map(str::to_owned)
            .filter(|t| !t.trim().is_empty()),
        calls,
    })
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
fn chat_body(model: &Model, system: &str, user: &str, schema: Option<&Value>) -> Value {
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
    fn reads_tool_calls_and_final_answers_in_both_formats() {
        let anthropic = json!({
            "stop_reason": "tool_use",
            "content": [
                { "type": "text", "text": "Looking." },
                { "type": "tool_use", "id": "toolu_1", "name": "search", "input": { "query": "Heat" } },
            ],
        });
        assert_eq!(
            anthropic_reply(&anthropic).unwrap(),
            Reply {
                text: Some("Looking.".into()),
                calls: vec![ToolCall {
                    id: "toolu_1".into(),
                    name: "search".into(),
                    args: json!({ "query": "Heat" })
                }],
            }
        );
        let refused = json!({ "stop_reason": "refusal", "content": [] });
        assert!(anthropic_reply(&refused).is_err());

        let openai = json!({ "choices": [{ "finish_reason": "tool_calls", "message": {
            "content": null,
            "tool_calls": [
                { "id": "c1", "type": "function", "function": { "name": "search", "arguments": "{\"query\":\"Heat\"}" } },
                // Some local servers send the arguments as an object and no id.
                { "type": "function", "function": { "name": "home", "arguments": { "sections": "recent" } } },
            ],
        } }] });
        let reply = openai_reply(&openai).unwrap();
        assert_eq!(reply.text, None);
        assert_eq!(reply.calls[0].args, json!({ "query": "Heat" }));
        assert_eq!(
            (reply.calls[1].id.as_str(), &reply.calls[1].args),
            ("call_1", &json!({ "sections": "recent" }))
        );
        let done = json!({ "choices": [{ "finish_reason": "stop", "message": { "content": "Try Heat." } }] });
        assert_eq!(
            openai_reply(&done).unwrap(),
            Reply {
                text: Some("Try Heat.".into()),
                calls: vec![]
            }
        );
    }

    #[test]
    fn sends_the_conversation_in_each_format() {
        let model = |kind| Model {
            kind,
            endpoint: "http://x".into(),
            model: "m".into(),
            key: None,
        };
        let call = ToolCall {
            id: "c1".into(),
            name: "search".into(),
            args: json!({ "query": "Heat" }),
        };
        let turns = [
            Turn::User("Heat?".into()),
            Turn::Model {
                text: None,
                calls: vec![call],
            },
            Turn::Results(vec![("c1".into(), "[]".into())]),
        ];
        let tools = [ToolDef {
            name: "search".into(),
            description: "Find".into(),
            schema: json!({ "type": "object" }),
        }];
        let a = anthropic_chat(&model(AiKind::Anthropic), "sys", &turns, &tools);
        assert_eq!(a["system"], "sys");
        assert_eq!(a["messages"][1]["content"][0]["type"], "tool_use");
        assert_eq!(a["messages"][2]["content"][0]["tool_use_id"], "c1");
        assert_eq!(a["tools"][0]["input_schema"]["type"], "object");
        let o = openai_chat(&model(AiKind::Ollama), "sys", &turns, &tools);
        assert_eq!(o["messages"][0]["role"], "system");
        assert_eq!(
            o["messages"][2]["tool_calls"][0]["function"]["arguments"],
            "{\"query\":\"Heat\"}"
        );
        assert_eq!(o["messages"][3]["role"], "tool");
        assert_eq!(o["tools"][0]["function"]["name"], "search");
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
