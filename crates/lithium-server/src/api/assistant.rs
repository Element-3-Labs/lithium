//! The assistant: a person asks in their own words ("a horror movie for tonight") and a model
//! answers with titles of their libraries, as tiles, and actions as buttons. The model reads
//! through tools that call this API with the person's own token (so permissions, age limits and
//! scopes apply unchanged) and never changes anything itself: the person presses the buttons.
//!
//! The model is the person's choice, else the server's default; a person's own model is only ever
//! used for them. Recaps ("Previously on…") are written once per person, episode and language.

use std::collections::HashSet;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use axum::http::{HeaderMap, Method, StatusCode};
use axum::{Extension, Json, Router, extract::State};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use utoipa::ToSchema;

use crate::AppState;
use crate::ai::{self, ToolCall, ToolDef, Turn};
use crate::api::assistant_admin::{AssistantGroup, Decision, decide};
use crate::api::items::{Item, visible_item};
use crate::auth::{Admin, CurrentUser, NOW};
use crate::error::{ApiError, ApiJson};
use crate::library::is_admin;
use crate::metadata::{SETTING_ASSISTANT_ENABLED, SETTING_ASSISTANT_MODEL, set_setting, setting};

/// The API router, for the tools' calls (set on the outer router: see `api::router`).
#[derive(Clone)]
pub struct ApiRouter(pub Router);

/// Tool rounds before the model must answer, and the time the whole answer may take.
const MAX_STEPS: usize = 8;
/// An admin's assistant acts on the server: acting on several things takes more rounds.
const MAX_STEPS_ADMIN: usize = 16;
const MAX_TIME: Duration = Duration::from_secs(120);
/// What a tool's answer may hold: the model reads it whole.
const MAX_RESULT: usize = 16_000;
/// The conversation sent back each time: its last turns.
const MAX_MESSAGES: usize = 16;

// ---- Which model answers ----

/// A model the person may use for their assistant.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct AssistantModel {
    pub id: i64,
    pub name: String,
    /// One of the person's own models.
    pub mine: bool,
    /// The server runs it itself: what it's asked goes to no outside service.
    pub on_server: bool,
    /// Whether it can call tools, as its last test found; none: untested.
    pub tools_ok: Option<bool>,
}

/// The person's assistant: whether it's there, the models they may use and which one answers.
#[derive(Debug, Serialize, ToSchema)]
pub struct MyAssistant {
    /// An admin can turn the assistant off for everyone.
    pub enabled: bool,
    /// On, with a model to answer: the button and the voice fallback are shown.
    pub available: bool,
    pub models: Vec<AssistantModel>,
    /// Whether the server's models are open to them; when not, only a model of their own answers.
    pub server_models: bool,
    /// The model the person chose; none: the server's default.
    pub chosen: Option<i64>,
    /// The server's default model, when it has one this person may use.
    pub default_model: Option<i64>,
    /// The model that answers now.
    pub effective: Option<i64>,
}

async fn enabled(state: &AppState) -> Result<bool, ApiError> {
    Ok(setting(&state.db, SETTING_ASSISTANT_ENABLED)
        .await?
        .as_deref()
        != Some("off"))
}

async fn default_model(state: &AppState) -> Result<Option<i64>, ApiError> {
    Ok(setting(&state.db, SETTING_ASSISTANT_MODEL)
        .await?
        .and_then(|v| v.parse().ok()))
}

/// The models `current` may use: their own, and when they may use the server's models
/// ([`server_models`]), those marked for everyone and the default (an admin: every server model).
async fn usable(state: &AppState, current: &CurrentUser) -> Result<Vec<AssistantModel>, ApiError> {
    Ok(sqlx::query_as(
        "SELECT id, name, owner_id IS NOT NULL AS mine, kind = 'local' AS on_server, tools_ok FROM ai_models
         WHERE owner_id = ?1 OR (owner_id IS NULL AND ?4 AND (for_everyone OR ?2 OR id = ?3))
         ORDER BY owner_id IS NULL, name, id",
    )
    .bind(current.user.id)
    .bind(is_admin(current))
    .bind(default_model(state).await?)
    .bind(server_models(current))
    .fetch_all(&state.db)
    .await?)
}

/// Whether `current` may use the server's models: an admin always, others when allowed.
fn server_models(current: &CurrentUser) -> bool {
    is_admin(current) || current.user.server_ai
}

async fn mine(state: &AppState, current: &CurrentUser) -> Result<MyAssistant, ApiError> {
    let models = usable(state, current).await?;
    let chosen: Option<i64> = sqlx::query_scalar("SELECT assistant_model FROM users WHERE id = ?")
        .bind(current.user.id)
        .fetch_one(&state.db)
        .await?;
    let has = |id: &Option<i64>| id.is_some_and(|id| models.iter().any(|m| m.id == id));
    let default_model = Some(default_model(state).await?).filter(has).flatten();
    // Nothing chosen and no default (the server's models closed to them): their own model answers.
    let effective = Some(chosen)
        .filter(has)
        .flatten()
        .or(default_model)
        .or_else(|| models.iter().find(|m| m.mine).map(|m| m.id));
    let enabled = enabled(state).await?;
    Ok(MyAssistant {
        enabled,
        available: enabled && effective.is_some(),
        chosen,
        default_model,
        effective,
        models,
        server_models: server_models(current),
    })
}

/// Your assistant: whether it's on, the models you may use and which one answers you.
#[utoipa::path(get, path = "/me/assistant", operation_id = "get_my_assistant", tag = "me",
    responses((status = 200, body = MyAssistant)))]
pub async fn get_mine(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<MyAssistant>, ApiError> {
    Ok(Json(mine(&state, &current).await?))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct MyAssistantUpdate {
    /// The model that answers you; none: the server's default.
    pub model: Option<i64>,
}

/// Chooses the model that answers your assistant.
#[utoipa::path(patch, path = "/me/assistant", operation_id = "update_my_assistant", tag = "me",
    request_body = MyAssistantUpdate,
    responses((status = 200, body = MyAssistant), (status = 400, body = crate::error::Problem)))]
pub async fn update_mine(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<MyAssistantUpdate>,
) -> Result<Json<MyAssistant>, ApiError> {
    if let Some(id) = body.model
        && !usable(&state, &current).await?.iter().any(|m| m.id == id)
    {
        return Err(ApiError::BadRequest("you can't use this model".into()));
    }
    sqlx::query("UPDATE users SET assistant_model = ? WHERE id = ?")
        .bind(body.model)
        .bind(current.user.id)
        .execute(&state.db)
        .await?;
    Ok(Json(mine(&state, &current).await?))
}

/// The assistant for everyone: on or off, and the model that answers people who chose none.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct AssistantSettings {
    pub enabled: bool,
    /// One of the server's models; none: only people who chose a model have the assistant.
    pub default_model: Option<i64>,
    /// What an admin's assistant may change on the server (default: every group). Deleting,
    /// settings and users always wait for the admin's Apply.
    #[serde(default = "all_groups")]
    pub admin_groups: Vec<AssistantGroup>,
}

fn all_groups() -> Vec<AssistantGroup> {
    AssistantGroup::ALL.to_vec()
}

/// The groups an admin's assistant may change, as a JSON list; none set: all of them.
const SETTING_ADMIN_GROUPS: &str = "assistant_admin_groups";

async fn admin_groups(state: &AppState) -> Result<Vec<AssistantGroup>, ApiError> {
    Ok(setting(&state.db, SETTING_ADMIN_GROUPS)
        .await?
        .and_then(|v| serde_json::from_str(&v).ok())
        .unwrap_or_else(all_groups))
}

/// The assistant's settings (admins).
#[utoipa::path(get, path = "/assistant/settings", operation_id = "get_assistant_settings", tag = "settings",
    responses((status = 200, body = AssistantSettings), (status = 403, body = crate::error::Problem)))]
pub async fn get_settings(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<AssistantSettings>, ApiError> {
    Ok(Json(AssistantSettings {
        enabled: enabled(&state).await?,
        default_model: default_model(&state).await?,
        admin_groups: admin_groups(&state).await?,
    }))
}

/// Turns the assistant on or off for everyone, and sets its default model (admins).
#[utoipa::path(put, path = "/assistant/settings", operation_id = "update_assistant_settings", tag = "settings",
    request_body = AssistantSettings,
    responses((status = 200, body = AssistantSettings), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn update_settings(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<AssistantSettings>,
) -> Result<Json<AssistantSettings>, ApiError> {
    if let Some(id) = body.default_model {
        let server: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM ai_models WHERE id = ? AND owner_id IS NULL)",
        )
        .bind(id)
        .fetch_one(&state.db)
        .await?;
        if !server {
            return Err(ApiError::BadRequest("no such server model".into()));
        }
    }
    set_setting(
        &state.db,
        SETTING_ASSISTANT_ENABLED,
        (!body.enabled).then_some("off"),
    )
    .await?;
    let id = body.default_model.map(|id| id.to_string());
    set_setting(&state.db, SETTING_ASSISTANT_MODEL, id.as_deref()).await?;
    let mut body = body;
    // In the switches' order, once each.
    body.admin_groups = AssistantGroup::ALL
        .into_iter()
        .filter(|g| body.admin_groups.contains(g))
        .collect();
    let groups = serde_json::to_string(&body.admin_groups).map_err(anyhow::Error::from)?;
    set_setting(&state.db, SETTING_ADMIN_GROUPS, Some(&groups)).await?;
    Ok(Json(body))
}

/// The model that answers `current`, its key opened; a plain error when there's none.
pub(crate) async fn model_for(
    state: &AppState,
    current: &CurrentUser,
) -> Result<(i64, ai::Model), ApiError> {
    let mine = mine(state, current).await?;
    if !mine.enabled {
        return Err(ApiError::BadRequest(
            "The assistant is turned off on this server.".into(),
        ));
    }
    let id = mine.effective.ok_or_else(|| {
        ApiError::BadRequest(if mine.server_models {
            "No AI model answers your assistant: choose one in Settings → AI assistant.".into()
        } else {
            "The server's AI models aren't open to you: add your own in Settings → AI assistant."
                .into()
        })
    })?;
    let model = ai::load(
        &state.db,
        &state.shares.secrets,
        &state.metadata.local_ai,
        id,
    )
    .await
    .map_err(|e| ApiError::BadRequest(e.to_string()))?
    .ok_or(ApiError::NotFound)?;
    // A person's own model never reaches the server's network (checked again: names move).
    if mine.models.iter().any(|m| m.id == id && m.mine) && !is_admin(current) {
        crate::api::models::Owner::Person {
            id: current.user.id,
            local_ok: false,
        }
        .check_endpoint(&model.endpoint)
        .await?;
    }
    Ok((id, model))
}

pub(crate) fn model_failed(e: ai::AiError) -> ApiError {
    ApiError::Rejected(
        StatusCode::BAD_GATEWAY,
        format!("The model didn't answer: {e}"),
    )
}

// ---- Asking ----

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum Speaker {
    User,
    Assistant,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct AssistantMessage {
    pub role: Speaker,
    pub text: String,
}

/// Where the person is, so "this", "who's that actor" and "we" make sense.
#[derive(Debug, Default, Deserialize, ToSchema)]
pub struct AssistantContext {
    /// The page shown (`/title/…`, `/libraries/…`).
    pub page: Option<String>,
    /// The title whose page is shown.
    pub title_id: Option<i64>,
    /// What plays, and where (seconds).
    pub playing_id: Option<i64>,
    pub position: Option<f64>,
    /// Profiles of the person's account watching together (their uids).
    #[serde(default)]
    pub watching_with: Vec<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct AssistantRequest {
    /// The conversation so far, the newest last (a person's message).
    pub messages: Vec<AssistantMessage>,
    #[serde(default)]
    pub context: AssistantContext,
    /// The language to answer in (`en`, `fr-CH`…); default: the person's.
    pub language: Option<String>,
}

/// What a button does.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ActionKind {
    /// Play the items now (in order).
    Play,
    Shuffle,
    /// Add the items to the queue.
    Queue,
    /// A radio of music like the items.
    Radio,
    /// Save the items as a playlist named `name`.
    SavePlaylist,
    /// Ask for a title the server doesn't have (`media`, `provider_id`).
    Request,
    /// Add a title to a library's wanted list (`library_id`, `media`, `provider_id`; admins).
    Follow,
    /// Match the item (`item_ids[0]`) to `provider_id` (admins).
    Rematch,
    /// Open a page (`path`).
    Open,
    /// Make a change an admin's assistant prepared (`method`, `path`, `body`; `label` says what it
    /// does): it runs only when pressed, through `POST /assistant/apply`. Never from the model.
    Apply,
}

/// A button under an answer: nothing happens until the person presses it.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct AssistantAction {
    pub kind: ActionKind,
    pub label: String,
    #[serde(default)]
    pub item_ids: Vec<i64>,
    pub name: Option<String>,
    /// `movie`, `show` or `album`, for requests and the wanted list.
    pub media: Option<String>,
    pub provider_id: Option<String>,
    pub library_id: Option<i64>,
    pub path: Option<String>,
    /// An `apply`'s API method (`POST`, `PUT`, `PATCH` or `DELETE`); its `path` is the API path.
    pub method: Option<String>,
    /// An `apply`'s JSON body.
    pub body: Option<Value>,
}

/// A row of titles in an answer.
#[derive(Debug, Serialize, ToSchema)]
pub struct AssistantSection {
    pub title: String,
    pub items: Vec<Item>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct AssistantAnswer {
    pub reply: String,
    pub sections: Vec<AssistantSection>,
    pub actions: Vec<AssistantAction>,
}

/// Asks the assistant: it reads the person's libraries through tools and answers with words,
/// rows of titles and buttons.
#[utoipa::path(post, path = "/assistant", operation_id = "ask_assistant", tag = "me",
    request_body = AssistantRequest,
    responses((status = 200, body = AssistantAnswer), (status = 400, body = crate::error::Problem),
        (status = 502, description = "The model didn't answer", body = crate::error::Problem)))]
pub async fn ask(
    State(state): State<AppState>,
    Extension(ApiRouter(inner)): Extension<ApiRouter>,
    headers: HeaderMap,
    current: CurrentUser,
    ApiJson(body): ApiJson<AssistantRequest>,
) -> Result<Json<AssistantAnswer>, ApiError> {
    let last = body
        .messages
        .last()
        .filter(|m| m.role == Speaker::User && !m.text.trim().is_empty())
        .ok_or_else(|| ApiError::BadRequest("ask something".into()))?;
    if last.text.len() > 2000 || body.messages.iter().any(|m| m.text.len() > 8000) {
        return Err(ApiError::BadRequest("that's too long to ask".into()));
    }
    let token = crate::auth::request_token(&headers)
        .ok_or(ApiError::Unauthorized)?
        .to_owned();
    let (model_id, model) = model_for(&state, &current).await?;
    let admin = is_admin(&current);
    let tools = Tools {
        state: &state,
        current: &current,
        inner: &inner,
        token: &token,
        allowed: if admin {
            admin_groups(&state).await?
        } else {
            Vec::new()
        },
        pending: Mutex::new(Vec::new()),
    };
    let system = system_prompt(&tools, &body).await?;
    let mut turns: Vec<Turn> = body
        .messages
        .iter()
        .rev()
        .take(MAX_MESSAGES)
        .rev()
        .map(|m| match m.role {
            Speaker::User => Turn::User(m.text.clone()),
            Speaker::Assistant => Turn::Model {
                text: Some(m.text.clone()),
                calls: Vec::new(),
            },
        })
        .collect();
    let defs = tool_defs(admin);
    let max_steps = if admin { MAX_STEPS_ADMIN } else { MAX_STEPS };
    let answer_only: Vec<ToolDef> = defs
        .iter()
        .filter(|d| d.name == "answer")
        .cloned()
        .collect();
    let client = &state.metadata.http.client;
    let started = Instant::now();
    // Every title the tools showed the model: what a reply names becomes tiles.
    let mut found = Vec::new();
    for step in 0..=max_steps {
        // Out of steps or time: it answers with what it found.
        let last_step = step == max_steps || started.elapsed() > MAX_TIME;
        let offered = if last_step { &answer_only } else { &defs };
        let (reply, usage) = ai::chat(client, &model, &system, &turns, offered)
            .await
            .map_err(model_failed)?;
        ai::record(&state.db, model_id, usage).await?;
        if let Some(answer) = reply.calls.iter().find(|c| c.name == "answer") {
            return Ok(Json(tools.answer(&answer.args, &found).await?));
        }
        if reply.calls.is_empty() || last_step {
            // Words only (small models often skip `answer`): the titles it names still show as tiles.
            let text = reply
                .text
                .unwrap_or_else(|| "I couldn't find an answer.".into());
            return Ok(Json(tools.answer(&json!({ "reply": text }), &found).await?));
        }
        let mut results = Vec::new();
        for call in &reply.calls {
            let text = match tools.run(call).await {
                Ok(text) => {
                    titles_in(&text, &mut found);
                    clip(text)
                }
                Err(problem) => format!("error: {problem}"),
            };
            results.push((call.id.clone(), text));
        }
        turns.push(Turn::Model {
            text: reply.text,
            calls: reply.calls,
        });
        turns.push(Turn::Results(results));
    }
    unreachable!("the last step always answers")
}

/// The instructions: who's asking, in which language, their libraries and where they are.
async fn system_prompt(tools: &Tools<'_>, body: &AssistantRequest) -> Result<String, ApiError> {
    let user = &tools.current.user;
    let language = body
        .language
        .clone()
        .or_else(|| user.spoken_language.clone())
        .unwrap_or_else(|| "en".into());
    let libraries = tools
        .api(Method::GET, "/libraries", None)
        .await
        .unwrap_or_default();
    let mut context = Vec::new();
    if let Some(page) = &body.context.page {
        context.push(format!("The page shown: {page}"));
    }
    let on_screen = match (body.context.title_id, &body.context.page) {
        (None, Some(page)) => tools.title_of_page(page).await,
        (id, _) => id,
    };
    for (what, id) in [
        ("The title on screen", on_screen),
        ("What plays now", body.context.playing_id),
    ] {
        if let Some(id) = id
            && let Ok(item) = visible_item(tools.state, tools.current, id).await
        {
            context.push(format!(
                "{what}: {} (id {}, {:?}{})",
                item.title,
                item.id,
                item.kind,
                item.year.map(|y| format!(", {y}")).unwrap_or_default()
            ));
        }
    }
    if let Some(position) = body.context.position {
        context.push(format!("Playing at {} seconds.", position.round()));
    }
    let household: Vec<Value> = tools
        .api(Method::GET, "/me/profiles", None)
        .await
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default();
    if household.len() > 1 {
        let people: Vec<String> = household
            .iter()
            .filter_map(|p| {
                Some(format!(
                    "{} ({})",
                    p["display_name"].as_str()?,
                    p["uid"].as_str()?
                ))
            })
            .collect();
        context.push(format!(
            "The profiles of their household (uids for `tastes`): {}",
            people.join(", ")
        ));
    }
    if !body.context.watching_with.is_empty() {
        context.push(format!(
            "Watching together, profiles (uids for `tastes`): {}",
            body.context.watching_with.join(", ")
        ));
    }
    let admin = if is_admin(tools.current) {
        let allowed: Vec<&str> = tools.allowed.iter().map(|g| g.name()).collect();
        let off: Vec<&str> = AssistantGroup::ALL
            .iter()
            .filter(|g| !tools.allowed.contains(g))
            .map(|g| g.name())
            .collect();
        format!(
            " This person is an admin: `server_problems` reads the server's errors, and `match_candidates` \
             finds what a wrongly matched title should be (propose a `rematch`).\n\
             As their admin's assistant you also run the server for them when they ask: the tools \
             list_downloads, add_download, list_requests, request_title, follow_title, list_wanted, \
             scan_library, list_libraries, server_status, the app_* tools, and `api_call` for anything \
             else (find the operation and its body with `api_operations` first; read before you change). \
             Do what they ask, one call per thing to change. Deleting, settings and users wait for \
             their Apply on a card under your answer (the tool says so): give each such call a short \
             `summary` in their language (\"Delete the download Dune\"), and say in your reply that \
             it waits for Apply. Say what you did. Never guess ids: read them first.\n\
             Allowed here: {}.{}",
            if allowed.is_empty() {
                "nothing".to_owned()
            } else {
                allowed.join(", ")
            },
            if off.is_empty() {
                String::new()
            } else {
                format!(
                    " Turned off by an admin (say so if asked): {}.",
                    off.join(", ")
                )
            }
        )
    } else {
        String::new()
    };
    Ok(format!(
        "You are the assistant of Lithium, a media server with libraries of movies, shows, music and radio. \
         You help {name} find something to watch or listen to, answer questions about titles, make \
         playlists and requests, and explain what happened in a show without spoiling what's next.{admin}\n\
         Answer in the language `{language}`, briefly and warmly.\n\
         Use the tools to find real titles of this person's libraries: never invent a title or an id. \
         `find_titles` filters by kinds, genres, years, rating and unwatched across libraries; genre names \
         must be exact: read them with `list_genres`. Prefer titles they haven't watched for suggestions. \
         `search` finds an artist or a show by name; `get_title` on it lists its albums or seasons: never \
         say someone has none without reading them. \
         For the best rated, use `find_titles` with sort `rating` and read their `scores`: titles without \
         scores have no rating yet, so say so rather than calling them the best. \
         For a title the server doesn't have, use `find_to_request` and propose a `request` action.\n\
         For what plays, playlists and requests, you propose actions as buttons the person presses \
         (play, shuffle, queue, radio, save_playlist, request, follow, rematch, open){changes}.\n\
         Finish by calling `answer` exactly once: a short reply, sections of item ids to show as tiles \
         (most relevant first, up to 12 each), and the actions. Titles always go in sections, never in \
         the reply: the reply is one or two sentences of plain text, without lists or markdown.\n\
         Their libraries: {libraries}\n{context}",
        name = user.display_name,
        context = context.join("\n"),
        changes = if is_admin(tools.current) {
            ""
        } else {
            ": you never change anything yourself"
        },
    ))
}

/// The titles (id, title) of every item in a tool's JSON result, once each.
fn titles_in(text: &str, found: &mut Vec<(i64, String)>) {
    fn walk(value: &Value, found: &mut Vec<(i64, String)>) {
        match value {
            Value::Array(list) => list.iter().for_each(|v| walk(v, found)),
            Value::Object(object) => {
                if let (Some(id), Some(title), true) = (
                    object.get("id").and_then(Value::as_i64),
                    object.get("title").and_then(Value::as_str),
                    object.contains_key("kind"),
                ) && !found.iter().any(|(seen, _)| *seen == id)
                {
                    found.push((id, title.to_owned()));
                }
                object.values().for_each(|v| walk(v, found));
            }
            _ => {}
        }
    }
    if let Ok(value) = serde_json::from_str::<Value>(text) {
        walk(&value, found);
    }
}

/// Where `title` first stands as whole words in `text` (both lower case).
fn whole(text: &str, title: &str) -> Option<usize> {
    let word = |c: Option<char>| c.is_some_and(char::is_alphanumeric);
    text.match_indices(title).map(|(at, _)| at).find(|&at| {
        !word(text[..at].chars().next_back()) && !word(text[at + title.len()..].chars().next())
    })
}

/// The ids of the `found` titles a reply names, in the order it names them (where one title
/// holds another, as "Alien" in "Aliens vs. Predator", the longer one).
fn named_titles(reply: &str, found: &[(i64, String)]) -> Vec<i64> {
    let text = reply.to_lowercase();
    let mut hits: Vec<(usize, usize, i64)> = found
        .iter()
        .filter(|(_, title)| title.chars().count() >= 2)
        .filter_map(|(id, title)| {
            let title = title.to_lowercase();
            whole(&text, &title).map(|at| (at, title.len(), *id))
        })
        .collect();
    hits.sort_by_key(|&(at, len, _)| (at, std::cmp::Reverse(len)));
    let mut end = 0;
    let mut ids = Vec::new();
    for (at, len, id) in hits {
        if at >= end || ids.is_empty() {
            ids.push(id);
            end = at + len;
        }
    }
    ids
}

/// A reply as the panel shows it: without markdown, and without the list lines naming titles
/// that show as tiles (nor a heading left over them).
fn plain_reply(reply: &str, shown: &[&str]) -> String {
    let shown: Vec<String> = shown.iter().map(|t| t.to_lowercase()).collect();
    let lines: Vec<String> = reply
        .lines()
        .map(|line| {
            line.replace("**", "")
                .replace("__", "")
                .trim_start_matches('#')
                .trim_end()
                .to_owned()
        })
        .collect();
    let listed = |line: &str| {
        let item = line.trim_start();
        let marker = item.starts_with(['-', '*', '•'])
            || item
                .split_once(['.', ')'])
                .is_some_and(|(n, _)| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()));
        let lower = item.to_lowercase();
        marker && shown.iter().any(|t| whole(&lower, t).is_some())
    };
    let mut dropped = vec![false; lines.len()];
    // From the end: a line ending in ":" goes when what follows it went.
    for i in (0..lines.len()).rev() {
        if listed(&lines[i]) {
            dropped[i] = true;
        } else if lines[i].trim_start().ends_with(':') {
            let next = (i + 1..lines.len()).find(|&j| !lines[j].trim().is_empty());
            dropped[i] = next.is_some_and(|j| dropped[j]);
        }
    }
    let mut out: Vec<&str> = Vec::new();
    for (line, gone) in lines.iter().zip(dropped) {
        if gone || (line.trim().is_empty() && out.last().is_none_or(|l| l.trim().is_empty())) {
            continue;
        }
        out.push(line);
    }
    while out.last().is_some_and(|l| l.trim().is_empty()) {
        out.pop();
    }
    out.join("\n")
}

fn clip(text: String) -> String {
    clip_to(text, MAX_RESULT)
}

fn clip_to(mut text: String, max: usize) -> String {
    if text.len() > max {
        let mut end = max;
        while !text.is_char_boundary(end) {
            end -= 1;
        }
        text.truncate(end);
        text.push_str("… (cut: ask for less)");
    }
    text
}

/// Keeps only what helps a model choose: an item's id, kind, title, year, genres, overview
/// (shortened), whether it was watched, its scores, credits and children (compacted too); other objects as they are.
fn compact(value: Value) -> Value {
    const KEEP: &[&str] = &[
        "id",
        "kind",
        "title",
        "year",
        "genres",
        "overview",
        "watched",
        "library_id",
        "index_number",
        "child_count",
        "air_date",
        "children",
        "credits",
        "scores",
    ];
    match value {
        Value::Array(list) => Value::Array(list.into_iter().map(compact).collect()),
        Value::Object(object)
            if object.contains_key("id")
                && object.contains_key("kind")
                && object.contains_key("title") =>
        {
            let mut kept = Map::new();
            for (key, value) in object {
                if KEEP.contains(&key.as_str()) {
                    let value = match (key.as_str(), value) {
                        ("overview", Value::String(text)) => {
                            Value::String(text.chars().take(240).collect())
                        }
                        (_, value) => compact(value),
                    };
                    kept.insert(key, value);
                }
            }
            Value::Object(kept)
        }
        Value::Object(object) => {
            Value::Object(object.into_iter().map(|(k, v)| (k, compact(v))).collect())
        }
        other => other,
    }
}

// ---- Tools ----

fn tool_defs(admin: bool) -> Vec<ToolDef> {
    let tool = |name: &str, description: &str, properties: Value, required: &[&str]| ToolDef {
        name: name.into(),
        description: description.into(),
        schema: json!({ "type": "object", "properties": properties, "required": required }),
    };
    let id = |what: &str| json!({ "type": "integer", "description": what });
    let text = |what: &str| json!({ "type": "string", "description": what });
    let ids = |what: &str| json!({ "type": "array", "items": { "type": "integer" }, "description": what });
    let mut defs = vec![
        tool(
            "search",
            "Find titles (movies, shows, artists, albums, videos) by words of their title.",
            json!({ "query": text("Words of the title"), "limit": id("How many (default 20)") }),
            &["query"],
        ),
        tool(
            "get_title",
            "One title with its details (overview, genres, cast and crew) and what it holds: an artist's \
             albums, an album's tracks, a show's seasons, a season's episodes.",
            json!({ "id": id("Item id") }),
            &["id"],
        ),
        tool(
            "list_genres",
            "The genres of a library, with how many titles each has: use these exact names.",
            json!({ "library_id": id("Library id") }),
            &["library_id"],
        ),
        tool(
            "browse_library",
            "Titles of one library, optionally filtered by words, genre or unwatched.",
            json!({ "library_id": id("Library id"), "query": text("Words of the title"),
                "unwatched": { "type": "boolean" }, "genre": text("An exact genre name"),
                "sort": text("title, added, year or rating"), "limit": id("How many (default 20)") }),
            &["library_id"],
        ),
        tool(
            "find_titles",
            "Titles across libraries matching rules: kinds (movie, show, episode, music for songs, video), \
             any of these genres, years, minimum rating, unwatched, recently added, length. Up to 12.",
            json!({
                "kinds": { "type": "array", "items": { "type": "string" } },
                "genres": { "type": "array", "items": { "type": "string" } },
                "libraries": ids("Only these libraries"),
                "year_from": id("From this year"), "year_to": id("Up to this year"),
                "min_rating": { "type": "number", "description": "0 to 10" },
                "unwatched": { "type": "boolean" },
                "added_within_days": id("Added in the last days"),
                "max_length_minutes": id("At most this long"),
                "sort": text("added, title, year, rating or random"),
            }),
            &["kinds"],
        ),
        tool(
            "home",
            "The person's home rows: next (continue watching), recent (recently added), top, rediscover.",
            json!({ "sections": text("Comma-separated: next, recent, top, rediscover") }),
            &[],
        ),
        tool(
            "list_playlists",
            "The person's playlists (Favorites and Later included).",
            json!({}),
            &[],
        ),
        tool(
            "radio_genres",
            "Music genres a radio can play, for a `radio` action on songs.",
            json!({}),
            &[],
        ),
        tool(
            "find_to_request",
            "Find a movie, show or album the server may not have, its provider_id, and whether it's here or coming.",
            json!({ "kind": text("movie, show or album"), "query": text("Its title") }),
            &["kind", "query"],
        ),
        tool(
            "tastes",
            "What the given profiles of the person's household watch and listen to: their most played \
             genres and recent titles. For picks everyone will like.",
            json!({ "uids": { "type": "array", "items": { "type": "string" }, "description": "Profile uids (default: the person)" } }),
            &[],
        ),
        tool(
            "episodes_watched",
            "A show's episodes the person watched, with their overviews, and the next one: what happened so far.",
            json!({ "show_id": id("The show's id (or one of its episodes')") }),
            &["show_id"],
        ),
    ];
    if admin {
        defs.push(tool(
            "server_problems",
            "The server's recent warnings and errors, its activity log and its jobs: why something failed.",
            json!({}),
            &[],
        ));
        defs.push(tool(
            "match_candidates",
            "What a title could be matched to at its provider (TMDB, TVmaze, MusicBrainz), best first.",
            json!({ "id": id("Item id"), "query": text("Other words to search for") }),
            &["id"],
        ));
        // The MCP tools agents use, acting as this admin; those already here keep their own form.
        for tool in admin_tools() {
            if !defs.iter().any(|d| d.name == tool.name) {
                defs.push(tool);
            }
        }
    }
    let actions = json!({
        "type": "array",
        "items": { "type": "object", "properties": {
            "kind": { "type": "string", "enum": ["play", "shuffle", "queue", "radio", "save_playlist",
                "request", "follow", "rematch", "open"] },
            "label": text("The button's words"),
            "item_ids": ids("The titles it acts on"),
            "name": text("A playlist's name"),
            "media": text("movie, show or album (request, follow)"),
            "provider_id": text("From find_to_request or match_candidates"),
            "library_id": id("The library (follow)"),
            "path": text("A page (open): /title/<id>, /libraries/<id>, /search?q=…"),
        }, "required": ["kind", "label"] },
    });
    defs.push(tool(
        "answer",
        "Your answer to the person: call it once, at the end.",
        json!({
            "reply": text("What you say: short"),
            "sections": { "type": "array", "items": { "type": "object", "properties": {
                "title": text("The row's title"), "item_ids": ids("Item ids, most relevant first"),
            }, "required": ["title", "item_ids"] } },
            "actions": actions,
        }),
        &["reply"],
    ));
    defs
}

/// The MCP tools (see `mcp`), for an admin's assistant: each with a `summary` the person sees on
/// the card of a change that waits for their Apply.
fn admin_tools() -> Vec<ToolDef> {
    crate::mcp::tools()
        .into_iter()
        .filter_map(|tool| {
            let mut schema = tool["inputSchema"].clone();
            schema["properties"]["summary"] = json!({ "type": "string",
                "description": "For a change: what it does, in a few words of the person's language (shown on its card)" });
            Some(ToolDef {
                name: tool["name"].as_str()?.to_owned(),
                description: tool["description"].as_str()?.to_owned(),
                schema,
            })
        })
        .collect()
}

/// What tools need: the person, their token for the API, the API itself.
struct Tools<'a> {
    state: &'a AppState,
    current: &'a CurrentUser,
    inner: &'a Router,
    token: &'a str,
    /// What an admin's assistant may change (empty for everyone else).
    allowed: Vec<AssistantGroup>,
    /// Changes waiting for the person's Apply: shown as cards under the answer.
    pending: Mutex<Vec<AssistantAction>>,
}

/// The most changes one answer may leave waiting for Apply.
const MAX_PENDING: usize = 10;

fn arg_i64(args: &Value, key: &str) -> Result<i64, String> {
    args[key]
        .as_i64()
        .ok_or_else(|| format!("{key} must be an integer"))
}

fn arg_str<'v>(args: &'v Value, key: &str) -> Result<&'v str, String> {
    args[key]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("{key} is required"))
}

impl Tools<'_> {
    async fn api(&self, method: Method, path: &str, body: Option<Value>) -> Result<String, String> {
        crate::mcp::run(self.inner, self.token, method, path, body).await
    }

    /// The API's JSON answer, compacted for the model.
    async fn read(&self, path: String) -> Result<String, String> {
        let text = self.api(Method::GET, &path, None).await?;
        Ok(serde_json::from_str::<Value>(&text)
            .map(|v| compact(v).to_string())
            .unwrap_or(text))
    }

    async fn run(&self, call: &ToolCall) -> Result<String, String> {
        let args = &call.args;
        if !args.is_object() && !args.is_null() {
            return Err("the arguments must be a JSON object".into());
        }
        let pairs = |keys: &[(&str, &str)]| {
            crate::mcp::query(
                &keys
                    .iter()
                    .map(|(param, key)| (*param, args.get(*key)))
                    .collect::<Vec<_>>(),
            )
        };
        let admin = is_admin(self.current);
        match call.name.as_str() {
            "search" => {
                arg_str(args, "query")?;
                self.read(format!(
                    "/search{}",
                    pairs(&[("q", "query"), ("limit", "limit")])
                ))
                .await
            }
            "get_title" => {
                let id = arg_i64(args, "id")?;
                let mut title = serde_json::from_str::<Value>(
                    &self.api(Method::GET, &format!("/items/{id}"), None).await?,
                )
                .map_err(|e| e.to_string())?;
                // What it holds: an artist's albums, an album's tracks, a show's seasons, a season's episodes.
                if matches!(
                    title["kind"].as_str(),
                    Some("artist" | "album" | "show" | "season")
                ) {
                    let children = self
                        .api(Method::GET, &format!("/items/{id}/children"), None)
                        .await?;
                    title["children"] =
                        serde_json::from_str(&children).map_err(|e| e.to_string())?;
                }
                Ok(compact(title).to_string())
            }
            "list_genres" => {
                self.read(format!(
                    "/libraries/{}/genres",
                    arg_i64(args, "library_id")?
                ))
                .await
            }
            "browse_library" => {
                let pairs = pairs(&[
                    ("q", "query"),
                    ("unwatched", "unwatched"),
                    ("genre", "genre"),
                    ("sort", "sort"),
                    ("limit", "limit"),
                ]);
                self.read(format!(
                    "/libraries/{}/items{pairs}",
                    arg_i64(args, "library_id")?
                ))
                .await
            }
            "find_titles" => {
                let mut rules = args.clone();
                rules["limit"] = json!(12);
                let text = self
                    .api(Method::POST, "/playlists/smart/preview", Some(rules))
                    .await?;
                Ok(serde_json::from_str::<Value>(&text)
                    .map(|v| compact(v).to_string())
                    .unwrap_or(text))
            }
            "home" => {
                self.read(format!("/home{}", pairs(&[("sections", "sections")])))
                    .await
            }
            "list_playlists" => self.read("/playlists".into()).await,
            "radio_genres" => self.read("/radio/genres".into()).await,
            "find_to_request" => {
                arg_str(args, "kind")?;
                arg_str(args, "query")?;
                self.read(format!(
                    "/requests/search{}",
                    pairs(&[("kind", "kind"), ("q", "query")])
                ))
                .await
            }
            "tastes" => self.tastes(args).await,
            "episodes_watched" => self.episodes_watched(arg_i64(args, "show_id")?).await,
            "server_problems" if admin => {
                let logs = self.api(Method::GET, "/server/logs", None).await?;
                let lines: Vec<Value> = serde_json::from_str::<Vec<Value>>(&logs)
                    .unwrap_or_default()
                    .into_iter()
                    .filter(|l| {
                        matches!(
                            l["level"].as_str(),
                            Some("WARN" | "ERROR" | "warn" | "error")
                        )
                    })
                    .rev()
                    .take(60)
                    .collect();
                let read = async |path: &str| -> Value {
                    self.api(Method::GET, path, None)
                        .await
                        .ok()
                        .and_then(|text| serde_json::from_str(&text).ok())
                        .unwrap_or_default()
                };
                let downloads = read("/downloads").await;
                let failed: Vec<Value> = downloads["downloads"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|d| {
                        ["error", "import_error", "stalled_minutes"]
                            .iter()
                            .any(|key| !d[key].is_null())
                    })
                    .map(|d| {
                        json!({ "name": d["name"], "state": d["state"], "error": d["error"],
                            "import_error": d["import_error"], "stalled_minutes": d["stalled_minutes"] })
                    })
                    .collect();
                // Each part cut on its own: a long activity log must not push out the failures.
                Ok([
                    ("Downloads with a problem", json!(failed), 4000),
                    (
                        "Download engine error",
                        downloads["engine_error"].clone(),
                        500,
                    ),
                    ("Warnings and errors, newest first", json!(lines), 6000),
                    ("Jobs", read("/activity").await, 3000),
                    (
                        "Activity log, newest first",
                        read("/server/activity-log").await,
                        2000,
                    ),
                ]
                .into_iter()
                .map(|(what, value, max)| format!("{what}: {}", clip_to(value.to_string(), max)))
                .collect::<Vec<_>>()
                .join("\n"))
            }
            "match_candidates" if admin => {
                self.read(format!(
                    "/items/{}/metadata/candidates{}",
                    arg_i64(args, "id")?,
                    pairs(&[("q", "query")])
                ))
                .await
            }
            other if admin && crate::mcp::tools().iter().any(|t| t["name"] == other) => {
                self.act(other, args).await
            }
            other => Err(format!("unknown tool {other}")),
        }
    }

    /// An MCP tool's call for an admin: reads and allowed changes run as them now; deleting,
    /// settings and users wait for their Apply; the rest is refused (see `assistant_admin`).
    async fn act(&self, name: &str, args: &Value) -> Result<String, String> {
        let args = args.as_object().cloned().unwrap_or_default();
        if name == "api_operations" {
            return Ok(crate::mcp::operations(
                args.get("tag").and_then(Value::as_str),
            ));
        }
        let (method, path, body) = crate::mcp::request_for(name, &args)?;
        match decide(&method, &path, &self.allowed) {
            Decision::Run => self.api(method, &path, body).await,
            Decision::Confirm => {
                let label: String = args
                    .get("summary")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_owned)
                    .unwrap_or_else(|| format!("{method} {path}"))
                    .chars()
                    .take(120)
                    .collect();
                let mut pending = self.pending.lock().expect("not poisoned");
                if pending.len() >= MAX_PENDING {
                    return Err(
                        "too many changes wait for Apply already: answer, and do the rest after"
                            .into(),
                    );
                }
                pending.push(AssistantAction {
                    kind: ActionKind::Apply,
                    label,
                    item_ids: Vec::new(),
                    name: None,
                    media: None,
                    provider_id: None,
                    library_id: None,
                    path: Some(path),
                    method: Some(method.to_string()),
                    body,
                });
                Ok(
                    "Not done yet: this change waits for the person to press Apply on its card \
                    under your answer. Say in your reply what it will do."
                        .into(),
                )
            }
            Decision::Refuse(why) => Err(why),
        }
    }

    /// The title of a page opened by its provider id (`/title/tmdb-603`, `/title/thetvdb-81189~2e5`:
    /// the apps' `titleRef` and `childRef`), as the person sees it here.
    async fn title_of_page(&self, page: &str) -> Option<i64> {
        let (provider, rest) = page.strip_prefix("/title/")?.split_once('-')?;
        let provider = match provider {
            "mb" => "musicbrainz",
            "tmdb" | "imdb" | "thetvdb" | "tvmaze" | "musicbrainz" => provider,
            _ => return None,
        };
        let (id, place) = rest
            .split_once('~')
            .map_or((rest, None), |(id, p)| (id, Some(p)));
        let list = async |path: String| -> Option<Vec<Value>> {
            serde_json::from_str(&self.api(Method::GET, &path, None).await.ok()?).ok()
        };
        let query = crate::mcp::query(&[(provider, Some(&json!(id)))]);
        let found = list(format!("/items/lookup{query}")).await?;
        // As the apps do: a title rather than an episode carrying the same id.
        let mut at = found
            .iter()
            .find(|i| !matches!(i["kind"].as_str(), Some("season" | "episode" | "track")))
            .or(found.first())?["id"]
            .as_i64()?;
        for number in place.into_iter().flat_map(|p| p.split('e')) {
            let number: i64 = number.parse().ok()?;
            at = list(format!("/items/{at}/children"))
                .await?
                .iter()
                .find(|c| c["index_number"] == number)?["id"]
                .as_i64()?;
        }
        Some(at)
    }

    /// Most played genres (the last year) and recent titles of the household's profiles.
    async fn tastes(&self, args: &Value) -> Result<String, String> {
        let user = &self.current.user;
        let holder = user.profile_of.unwrap_or(user.id);
        let mut uids: Vec<String> = args["uids"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|u| u.as_str().map(str::to_owned))
            .take(10)
            .collect();
        if uids.is_empty() {
            uids.push(user.uid.clone());
        }
        let mut people = Vec::new();
        for uid in uids {
            // Only the person's account and its profiles.
            let found: Option<(i64, String)> = sqlx::query_as(
                "SELECT id, display_name FROM users WHERE uid = ? AND (id = ?2 OR profile_of = ?2)",
            )
            .bind(&uid)
            .bind(holder)
            .fetch_optional(&self.state.db)
            .await
            .map_err(|e| e.to_string())?;
            let Some((id, name)) = found else {
                continue;
            };
            let genres: Vec<(String, i64)> = sqlx::query_as(
                "SELECT g.value, count(*) AS n FROM plays p
                   JOIN items i ON i.id = p.item_id
                   LEFT JOIN items a ON a.id = i.parent_id
                   LEFT JOIN items b ON b.id = a.parent_id,
                   json_each(CASE WHEN i.genres != '[]' THEN i.genres WHEN a.genres != '[]' THEN a.genres
                                  ELSE coalesce(b.genres, '[]') END) g
                 WHERE p.user_id = ? AND p.started_at >= date('now', '-365 days')
                 GROUP BY g.value ORDER BY n DESC LIMIT 12",
            )
            .bind(id)
            .fetch_all(&self.state.db)
            .await
            .map_err(|e| e.to_string())?;
            // Only titles the asker may see: a kid's answer never names a parent's film.
            let recent: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                "SELECT t.title FROM plays p JOIN items i ON i.id = p.item_id
                 LEFT JOIN items a ON a.id = i.parent_id
                 JOIN items t ON t.id = CASE i.kind WHEN 'episode' THEN a.parent_id WHEN 'track' THEN a.id ELSE i.id END
                 WHERE p.user_id = ? AND {}
                 GROUP BY t.id ORDER BY max(p.started_at) DESC LIMIT 12",
                crate::library::item_visible("t", self.current)
            )))
            .bind(id)
            .fetch_all(&self.state.db)
            .await
            .map_err(|e| e.to_string())?;
            people.push(
                json!({ "uid": uid, "name": name, "top_genres": genres, "recent_titles": recent }),
            );
        }
        Ok(Value::Array(people).to_string())
    }

    /// A show's episodes the person watched (overviews), and the next one, without its overview.
    async fn episodes_watched(&self, id: i64) -> Result<String, String> {
        let (show, episodes) = watched_episodes(self.state, self.current, id)
            .await
            .map_err(|e| e.to_string())?;
        Ok(json!({ "show": show.title, "show_id": show.id, "episodes": episodes }).to_string())
    }

    /// The model's `answer`, checked: tiles of titles this person may see, actions they may use.
    async fn answer(
        &self,
        args: &Value,
        found: &[(i64, String)],
    ) -> Result<AssistantAnswer, ApiError> {
        let admin = is_admin(self.current);
        let mut sections = Vec::new();
        let mut seen = HashSet::new();
        for section in args["sections"].as_array().into_iter().flatten().take(4) {
            let mut items = Vec::new();
            for id in section["item_ids"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_i64)
                .take(24)
            {
                if seen.insert(id)
                    && let Ok(item) = visible_item(self.state, self.current, id).await
                {
                    items.push(item);
                }
            }
            if !items.is_empty() {
                sections.push(AssistantSection {
                    title: section["title"].as_str().unwrap_or_default().to_owned(),
                    items,
                });
            }
        }
        let mut actions = Vec::new();
        for action in args["actions"].as_array().into_iter().flatten().take(6) {
            let Ok(mut action) = serde_json::from_value::<AssistantAction>(action.clone()) else {
                continue;
            };
            // An `apply` comes only from a change the tools prepared, never from the model.
            if action.kind == ActionKind::Apply
                || (matches!(action.kind, ActionKind::Follow | ActionKind::Rematch) && !admin)
            {
                continue;
            }
            action.method = None;
            action.body = None;
            if let Some(path) = &action.path
                && (!path.starts_with('/') || path.starts_with("//") || path.contains('\\'))
            {
                continue;
            }
            let mut kept = Vec::new();
            for id in action.item_ids.iter().take(200) {
                if visible_item(self.state, self.current, *id).await.is_ok() {
                    kept.push(*id);
                }
            }
            action.item_ids = kept;
            let needs_items = matches!(
                action.kind,
                ActionKind::Play
                    | ActionKind::Shuffle
                    | ActionKind::Queue
                    | ActionKind::Radio
                    | ActionKind::SavePlaylist
                    | ActionKind::Rematch
            );
            let complete = match action.kind {
                ActionKind::Request => action.media.is_some() && action.provider_id.is_some(),
                ActionKind::Follow => {
                    action.media.is_some()
                        && action.provider_id.is_some()
                        && action.library_id.is_some()
                }
                ActionKind::Rematch => action.provider_id.is_some(),
                ActionKind::Open => action.path.is_some(),
                _ => true,
            };
            if complete && (!needs_items || !action.item_ids.is_empty()) {
                action.label = action.label.chars().take(60).collect();
                actions.push(action);
            }
        }
        // The changes waiting for Apply, in the order they were prepared.
        actions.extend(self.pending.lock().expect("not poisoned").drain(..));
        let mut reply = args["reply"].as_str().unwrap_or_default().to_owned();
        // Titles the reply lists without tiles: shown as tiles, in the order it names them.
        if sections.is_empty() {
            let mut items = Vec::new();
            for id in named_titles(&reply, found) {
                if let Ok(item) = visible_item(self.state, self.current, id).await {
                    items.push(item);
                }
            }
            if !items.is_empty() {
                sections.push(AssistantSection {
                    title: String::new(),
                    items,
                });
            }
        }
        let shown: Vec<&str> = sections
            .iter()
            .flat_map(|s| s.items.iter().map(|i| i.title.as_str()))
            .collect();
        reply = plain_reply(&reply, &shown);
        if reply.trim().is_empty() && sections.is_empty() && actions.is_empty() {
            return Err(model_failed(ai::AiError("its answer was empty".into())));
        }
        Ok(AssistantAnswer {
            reply,
            sections,
            actions,
        })
    }
}

#[derive(Debug, Serialize, sqlx::FromRow)]
struct EpisodeSeen {
    id: i64,
    season: Option<i64>,
    episode: Option<i64>,
    title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    overview: Option<String>,
    watched: bool,
}

/// The show of item `id` (a show, season or episode) and, in order, its episodes the person
/// watched up to their last one, then the next. Only watched ones keep their overview (no spoilers):
/// the one they are in the middle of isn't watched yet.
async fn watched_episodes(
    state: &AppState,
    current: &CurrentUser,
    id: i64,
) -> Result<(Item, Vec<EpisodeSeen>), ApiError> {
    let mut show = visible_item(state, current, id).await?;
    while let Some(parent) = show.parent_id {
        show = visible_item(state, current, parent).await?;
    }
    let all: Vec<EpisodeSeen> = sqlx::query_as(
        "SELECT e.id, s.index_number AS season, e.index_number AS episode, e.title, e.overview,
                coalesce(st.watched, 0) AS watched
         FROM items e JOIN items s ON s.id = e.parent_id
         LEFT JOIN user_item_state st ON st.item_id = e.id AND st.user_id = ?
         WHERE s.parent_id = ? AND e.kind = 'episode'
         ORDER BY s.index_number, e.index_number",
    )
    .bind(current.user.id)
    .bind(show.id)
    .fetch_all(&state.db)
    .await?;
    let last = all.iter().rposition(|e| e.watched);
    let mut episodes: Vec<EpisodeSeen> = match last {
        Some(last) => all.into_iter().take(last + 2).collect(),
        None => all.into_iter().take(1).collect(),
    };
    for unseen in episodes.iter_mut().filter(|e| !e.watched) {
        unseen.overview = None;
    }
    // The last 30 watched are enough to tell the story so far.
    let start = episodes.len().saturating_sub(31);
    Ok((show, episodes.split_off(start)))
}

// ---- Previously on ----

#[derive(Debug, Deserialize, ToSchema)]
pub struct RecapRequest {
    /// The show (or one of its episodes).
    pub item_id: i64,
    /// The language to write in; default: the person's.
    pub language: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Recap {
    /// The next episode to watch, the recap covering what comes before it.
    pub next_id: Option<i64>,
    pub recap: String,
}

// ---- Applying a prepared change ----

/// A change an admin's assistant prepared (an `apply` action's `method`, `path` and `body`).
#[derive(Debug, Deserialize, ToSchema)]
pub struct AssistantApply {
    /// `POST`, `PUT`, `PATCH` or `DELETE`.
    pub method: String,
    /// The API path (under `/api/v1`), with its query.
    pub path: String,
    pub body: Option<Value>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct AssistantApplied {
    /// What the API answered (shortened).
    pub result: String,
}

/// Makes a change the assistant prepared, once the admin pressed Apply: checked again against
/// what the assistant may change here, then run as the caller (their token's scope applies).
#[utoipa::path(post, path = "/assistant/apply", operation_id = "apply_assistant_change", tag = "settings",
    request_body = AssistantApply,
    responses((status = 200, body = AssistantApplied), (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem)))]
pub async fn apply(
    State(state): State<AppState>,
    Extension(ApiRouter(inner)): Extension<ApiRouter>,
    headers: HeaderMap,
    _: Admin,
    ApiJson(body): ApiJson<AssistantApply>,
) -> Result<Json<AssistantApplied>, ApiError> {
    let method = match body.method.to_ascii_uppercase().as_str() {
        "POST" => Method::POST,
        "PUT" => Method::PUT,
        "PATCH" => Method::PATCH,
        "DELETE" => Method::DELETE,
        _ => {
            return Err(ApiError::BadRequest(
                "method must be POST, PUT, PATCH or DELETE".into(),
            ));
        }
    };
    let path = body
        .path
        .strip_prefix(crate::api::PREFIX)
        .unwrap_or(&body.path);
    let route = path.split('?').next().unwrap_or(path);
    // One API path: no way out of /api/v1.
    if !route.starts_with('/')
        || path.contains("..")
        || path.contains("//")
        || path.contains(['#', '\\'])
    {
        return Err(ApiError::BadRequest("not an API path".into()));
    }
    if crate::auth::reads(&method, route) {
        return Err(ApiError::BadRequest(
            "nothing to apply: it only reads".into(),
        ));
    }
    if let Decision::Refuse(why) = decide(&method, path, &admin_groups(&state).await?) {
        return Err(ApiError::Rejected(StatusCode::FORBIDDEN, why));
    }
    let token = crate::auth::request_token(&headers).ok_or(ApiError::Unauthorized)?;
    let result = crate::mcp::run(&inner, token, method, path, body.body)
        .await
        .map_err(ApiError::BadRequest)?;
    Ok(Json(AssistantApplied {
        result: clip_to(result, 4000),
    }))
}

/// "Previously on…": what happened in a show up to where the person is, without spoilers
/// (written once per person, episode and language).
#[utoipa::path(post, path = "/assistant/recap", operation_id = "assistant_recap", tag = "me",
    request_body = RecapRequest,
    responses((status = 200, body = Recap), (status = 400, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem), (status = 502, body = crate::error::Problem)))]
pub async fn recap(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<RecapRequest>,
) -> Result<Json<Recap>, ApiError> {
    let (show, episodes) = watched_episodes(&state, &current, body.item_id).await?;
    if !episodes.iter().any(|e| e.watched) {
        return Err(ApiError::BadRequest(
            "Nothing watched yet: no recap needed.".into(),
        ));
    }
    // The one after the last watched, not a special or an episode skipped on the way: those stay
    // unwatched, and the recap kept under them would never move on.
    let next = episodes.last().filter(|e| !e.watched).map(|e| e.id);
    let key = next.unwrap_or(show.id);
    let language = body
        .language
        .or_else(|| current.user.spoken_language.clone())
        .unwrap_or_else(|| "en".into());
    let cached: Option<String> = sqlx::query_scalar(
        "SELECT recap FROM assistant_recaps WHERE user_id = ? AND item_id = ? AND language = ?",
    )
    .bind(current.user.id)
    .bind(key)
    .bind(&language)
    .fetch_optional(&state.db)
    .await?;
    if let Some(recap) = cached {
        return Ok(Json(Recap {
            next_id: next,
            recap,
        }));
    }
    let (model_id, model) = model_for(&state, &current).await?;
    let schema = json!({
        "type": "object",
        "properties": { "recap": { "type": "string" } },
        "required": ["recap"],
        "additionalProperties": false,
    });
    let watched: Vec<&EpisodeSeen> = episodes.iter().filter(|e| e.watched).collect();
    let system = format!(
        "You write \"Previously on\" recaps of TV shows, in the language `{language}`: 4 to 8 short \
         sentences on what happened in the episodes given, the most recent in most detail. Only what \
         these episodes tell: nothing about what comes next."
    );
    let user = format!(
        "{}: {}",
        show.title,
        serde_json::to_string(&watched).unwrap_or_default()
    );
    let (answer, usage) = ai::ask(&state.metadata.http.client, &model, &system, &user, &schema)
        .await
        .map_err(model_failed)?;
    ai::record(&state.db, model_id, usage).await?;
    let recap = answer["recap"]
        .as_str()
        .filter(|r| !r.trim().is_empty())
        .ok_or_else(|| model_failed(ai::AiError("an empty recap".into())))?
        .to_owned();
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT OR REPLACE INTO assistant_recaps (user_id, item_id, language, recap, created_at)
         VALUES (?, ?, ?, ?, {NOW})"
    )))
    .bind(current.user.id)
    .bind(key)
    .bind(&language)
    .bind(&recap)
    .execute(&state.db)
    .await?;
    Ok(Json(Recap {
        next_id: next,
        recap,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compact_keeps_what_a_model_needs() {
        let item = json!({ "id": 1, "kind": "movie", "title": "Heat", "year": 1995, "poster_url": "/p",
            "colors": { "a": 1 }, "overview": "x".repeat(500), "genres": ["Crime"],
            "scores": [{ "source": "tmdb", "value": 8.3, "max": 10.0 }] });
        let kept = compact(json!({ "items": [item], "count": 1 }));
        let muse = compact(
            json!({ "id": 2, "kind": "artist", "title": "Muse", "poster_url": "/p",
            "children": [{ "id": 3, "kind": "album", "title": "Absolution", "poster_url": "/a" }] }),
        );
        assert_eq!(muse["children"][0]["title"], "Absolution");
        assert!(muse["children"][0].get("poster_url").is_none());
        assert_eq!(kept["count"], 1);
        let heat = &kept["items"][0];
        assert_eq!(heat["title"], "Heat");
        assert_eq!(heat["scores"][0]["value"], 8.3);
        assert!(heat.get("poster_url").is_none() && heat.get("colors").is_none());
        assert_eq!(heat["overview"].as_str().unwrap().len(), 240);
    }

    #[test]
    fn a_reply_listing_titles_gets_them_as_tiles() {
        let mut found = Vec::new();
        titles_in(
            &json!({ "items": [
                { "id": 1, "kind": "movie", "title": "28 Days Later" },
                { "id": 2, "kind": "movie", "title": "28 Years Later" },
                { "id": 3, "kind": "movie", "title": "28 Years Later: The Bone Temple" },
                { "id": 4, "kind": "movie", "title": "Alien" },
                { "id": 5, "kind": "movie", "title": "Up" },
            ] })
            .to_string(),
            &mut found,
        );
        let reply = "Great! Here are horror films you haven't seen:\n\n**Top picks:**\n\n\
            1. **28 Years Later: The Bone Temple** (2026) - A new chapter\n\
            2. **28 Days Later** (2002) - A virus escapes\n\n\
            Would you like to play one? Something upbeat would be odd.";
        // In the order named; the Bone Temple, not the shorter title inside it; not "up" in "upbeat".
        assert_eq!(named_titles(reply, &found), [3, 1]);
        assert_eq!(
            plain_reply(reply, &["28 Days Later", "28 Years Later: The Bone Temple"]),
            "Would you like to play one? Something upbeat would be odd."
        );
        // Words without tiles keep their text, without markdown.
        assert_eq!(plain_reply("**Hi**\n- one", &[]), "Hi\n- one");
    }

    #[test]
    fn long_results_are_cut_on_a_character() {
        let text = "é".repeat(MAX_RESULT);
        let cut = clip(text);
        assert!(cut.ends_with("(cut: ask for less)"));
        assert!(cut.len() < MAX_RESULT + 40);
    }

    #[test]
    fn admins_get_the_server_tools() {
        let names = |admin| {
            tool_defs(admin)
                .into_iter()
                .map(|d| d.name)
                .collect::<Vec<_>>()
        };
        assert!(!names(false).contains(&"server_problems".to_owned()));
        assert!(names(true).contains(&"match_candidates".to_owned()));
        assert_eq!(names(false).last().map(String::as_str), Some("answer"));
        // An admin's assistant gets the MCP tools, each once; others don't.
        let admin = names(true);
        assert!(
            admin.contains(&"api_call".to_owned()) && admin.contains(&"list_downloads".to_owned())
        );
        assert!(!names(false).contains(&"api_call".to_owned()));
        assert_eq!(admin.iter().filter(|n| *n == "search").count(), 1);
        assert_eq!(admin.last().map(String::as_str), Some("answer"));
    }
}
