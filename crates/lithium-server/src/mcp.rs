//! The MCP endpoint (`POST /mcp`): agents use Lithium through tools, each a call into the API
//! with the caller's own token, so permissions and token scopes apply unchanged.
//!
//! shortcut: a hand-rolled subset of MCP's Streamable HTTP transport, stateless, with JSON
//! responses only: `initialize`, `ping`, `tools/list`, `tools/call`. No SSE streams, sessions,
//! resources, prompts or batches; no OAuth (clients send `Authorization: Bearer <token>`). A client
//! that can only sign in with OAuth needs the authorization flow added.

use axum::Json;
use axum::Router;
use axum::body::{Body, Bytes};
use axum::http::{HeaderMap, Method, Request, StatusCode, header};
use axum::response::{IntoResponse, Response};
use percent_encoding::{NON_ALPHANUMERIC, utf8_percent_encode};
use serde_json::{Map, Value, json};
use tower::ServiceExt;

use crate::VERSION;
use crate::api::PREFIX;

/// Protocol versions this endpoint speaks, newest first.
const VERSIONS: &[&str] = &["2025-06-18", "2025-03-26", "2024-11-05"];

const INSTRUCTIONS: &str = "Lithium is a media server: libraries of movies, shows and music, \
playlists, requests, a wanted list and downloads. Find titles with `search`, then use their ids. \
The person's open Lithium apps (desktop, browser, TV, phone) can be driven with the `app_*` tools: \
start with `list_apps`. Anything else is reachable with `api_operations` and `api_call`. \
Each tool acts as the person who made the token, within its scope (read, control, manage or full).";

/// Handles one JSON-RPC message. `inner` is the API router; `token` the caller's bearer token.
pub async fn handle(inner: Router, headers: HeaderMap, body: Bytes) -> Response {
    // Bearer only: a browser's cookie must never reach this endpoint from another page.
    let Some(token) = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(str::to_owned)
    else {
        return (
            StatusCode::UNAUTHORIZED,
            "send Authorization: Bearer <API token>",
        )
            .into_response();
    };
    let Ok(message) = serde_json::from_slice::<Value>(&body) else {
        return rpc_error(Value::Null, -32700, "parse error");
    };
    let (Some(method), id) = (message["method"].as_str(), message.get("id").cloned()) else {
        return rpc_error(
            message.get("id").cloned().unwrap_or(Value::Null),
            -32600,
            "invalid request",
        );
    };
    // Notifications (no id) and responses get no answer.
    let Some(id) = id else {
        return StatusCode::ACCEPTED.into_response();
    };
    let params = &message["params"];
    let result = match method {
        "initialize" => {
            let asked = params["protocolVersion"].as_str().unwrap_or_default();
            let version = VERSIONS
                .iter()
                .find(|v| **v == asked)
                .unwrap_or(&VERSIONS[0]);
            json!({
                "protocolVersion": version,
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "lithium", "title": "Lithium", "version": VERSION },
                "instructions": INSTRUCTIONS,
            })
        }
        "ping" => json!({}),
        "tools/list" => json!({ "tools": tools() }),
        "tools/call" => {
            let name = params["name"].as_str().unwrap_or_default();
            let args = params["arguments"].as_object().cloned().unwrap_or_default();
            match call(&inner, &token, name, &args).await {
                Ok(text) => {
                    json!({ "content": [{ "type": "text", "text": text }], "isError": false })
                }
                Err(text) => {
                    json!({ "content": [{ "type": "text", "text": text }], "isError": true })
                }
            }
        }
        _ => return rpc_error(id, -32601, "method not found"),
    };
    Json(json!({ "jsonrpc": "2.0", "id": id, "result": result })).into_response()
}

fn rpc_error(id: Value, code: i64, message: &str) -> Response {
    Json(json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } }))
        .into_response()
}

/// `{name, description, inputSchema}` for each tool.
pub(crate) fn tools() -> Vec<Value> {
    let id = |what: &str| json!({ "type": "integer", "description": what });
    let text = |what: &str| json!({ "type": "string", "description": what });
    let tool = |name: &str, description: &str, properties: Value, required: &[&str]| {
        json!({
            "name": name,
            "description": description,
            "inputSchema": { "type": "object", "properties": properties, "required": required },
        })
    };
    let paging = json!({ "type": "integer", "description": "How many (default 20)" });
    vec![
        tool(
            "search",
            "Find movies, shows, artists and videos on this server by title. Read.",
            json!({ "query": text("Words of the title"), "limit": paging }),
            &["query"],
        ),
        tool(
            "get_title",
            "One title (movie, show, season, episode, album, track…) with its files and details. Read.",
            json!({ "id": id("Item id, from search or a library") }),
            &["id"],
        ),
        tool(
            "list_libraries",
            "The libraries this person can see, with their kind. Read.",
            json!({}),
            &[],
        ),
        tool(
            "browse_library",
            "Titles of a library, optionally filtered. Read.",
            json!({ "library_id": id("Library id"), "query": text("Words of the title"),
                "unwatched": { "type": "boolean", "description": "Only titles not watched yet" },
                "genre": text("A genre"), "sort": text("title, added, year or rating"), "limit": paging }),
            &["library_id"],
        ),
        tool(
            "home",
            "This person's home rows: continue watching (next), recently added (recent), top picks (top). Read.",
            json!({ "sections": text("Comma-separated: next, recent, top, rediscover (default all)") }),
            &[],
        ),
        tool(
            "list_playlists",
            "This person's playlists, Favorites and Later included, and those shared with them. Read.",
            json!({}),
            &[],
        ),
        tool(
            "create_playlist",
            "Make a playlist. Control.",
            json!({ "name": text("Its name"), "description": text("What it's for") }),
            &["name"],
        ),
        tool(
            "add_to_playlist",
            "Add titles at the end of a playlist (albums, shows and artists add all they hold). Control.",
            json!({ "playlist_id": id("Playlist id"), "item_ids": { "type": "array", "items": { "type": "integer" }, "description": "Item ids" } }),
            &["playlist_id", "item_ids"],
        ),
        tool(
            "find_to_request",
            "Find a movie, show, album or artist to ask for, and whether it's already here or coming. Read.",
            json!({ "kind": text("movie, show, album or artist"), "query": text("Its title or name") }),
            &["kind", "query"],
        ),
        tool(
            "request_title",
            "Ask for a movie, show, album or artist the server doesn't have (use find_to_request for its provider_id). Control.",
            json!({ "kind": text("movie, show, album or artist"), "provider_id": text("From find_to_request"), "message": text("A note for the admins") }),
            &["kind", "provider_id"],
        ),
        tool(
            "list_requests",
            "This person's requests (admins: everyone's with scope all). Read.",
            json!({ "scope": text("mine (default) or all") }),
            &[],
        ),
        tool(
            "follow_title",
            "Add a movie or show to a library's wanted list, to get it when available. Full; admins only.",
            json!({ "library_id": id("Library id"), "kind": text("movie or show"), "provider_id": text("From find_to_request") }),
            &["library_id", "kind", "provider_id"],
        ),
        tool(
            "list_wanted",
            "The wanted list and each entry's status. Read.",
            json!({ "kind": text("movie, show or album") }),
            &[],
        ),
        tool(
            "list_downloads",
            "Downloads with their live progress. Read.",
            json!({}),
            &[],
        ),
        tool(
            "add_download",
            "Start a download from a magnet link or a .torrent URL. Full; admins only.",
            json!({ "link": text("Magnet link or .torrent URL"), "library_id": id("Library it goes to") }),
            &["link"],
        ),
        tool(
            "scan_library",
            "Look for new, changed or removed files in a library. Full; admins only.",
            json!({ "library_id": id("Library id") }),
            &["library_id"],
        ),
        tool(
            "server_status",
            "The server's name, version and health. Read.",
            json!({}),
            &[],
        ),
        tool(
            "list_apps",
            "The Lithium apps open now (desktop, browser, TV, phone) that this person may drive, \
            with the page each shows, what plays and the actions available. Admins see everyone's. Read.",
            json!({}),
            &[],
        ),
        tool(
            "app_navigate",
            "Open a page in an app: / (home), /search?q=…, /discover, /calendar, /requests, \
            /title/<server>:<id>, /libraries/<server>/<id>, /playlists/<server>/<id>, /settings. Control.",
            json!({ "app_id": id("From list_apps"), "path": text("The page's path") }),
            &["app_id", "path"],
        ),
        tool(
            "app_command",
            "Tell an app what to do in words, like its voice control: \"play Sintel\", \"shuffle Out of It\", \
            \"resume\", \"queue Divider\", \"mark watched\". English or French. Control.",
            json!({ "app_id": id("From list_apps"), "text": text("The command") }),
            &["app_id", "text"],
        ),
        tool(
            "app_player",
            "Control what an app plays: pause, play, toggle, next, previous, stop, louder, softer, mute; \
            seek (value: seconds), volume (value: 0 to 1), jump (value: index in the queue). Control.",
            json!({ "app_id": id("From list_apps"), "command": text("The control"),
                "value": { "type": "number", "description": "For seek, volume and jump" } }),
            &["app_id", "command"],
        ),
        tool(
            "app_action",
            "Run one of the actions an app lists for what it shows (see list_apps). Control.",
            json!({ "app_id": id("From list_apps"), "action_id": text("The action's id") }),
            &["app_id", "action_id"],
        ),
        tool(
            "api_operations",
            "Every operation of Lithium's API (method, path, summary), to use with api_call. \
            Filter by tag: system, auth, me, users, requests, playlists, libraries, items, playback, \
            settings, acquisition, server, monitoring. Read.",
            json!({ "tag": text("Only this tag") }),
            &[],
        ),
        tool(
            "api_call",
            "Call any operation of Lithium's API (see api_operations). Allowed only within the token's scope.",
            json!({ "method": text("GET, POST, PUT, PATCH or DELETE"), "path": text("Like /libraries/3/items"),
                "query": { "type": "object", "description": "Query parameters" },
                "body": { "type": "object", "description": "JSON body" } }),
            &["method", "path"],
        ),
    ]
}

/// The API request a tool makes: method, path under `/api/v1` with its query, JSON body.
pub(crate) type Call = (Method, String, Option<Value>);

fn int(args: &Map<String, Value>, key: &str) -> Result<i64, String> {
    args.get(key)
        .and_then(Value::as_i64)
        .ok_or_else(|| format!("{key} must be an integer"))
}

fn string<'a>(args: &'a Map<String, Value>, key: &str) -> Result<&'a str, String> {
    args.get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("{key} is required"))
}

/// `?a=1&b=x` from the arguments present (strings, numbers, booleans).
pub(crate) fn query(pairs: &[(&str, Option<&Value>)]) -> String {
    let parts: Vec<String> = pairs
        .iter()
        .filter_map(|(key, value)| {
            let value = match (*value)? {
                Value::String(s) => s.clone(),
                Value::Number(n) => n.to_string(),
                Value::Bool(b) => b.to_string(),
                _ => return None,
            };
            Some(format!(
                "{key}={}",
                utf8_percent_encode(&value, NON_ALPHANUMERIC)
            ))
        })
        .collect();
    if parts.is_empty() {
        String::new()
    } else {
        format!("?{}", parts.join("&"))
    }
}

pub(crate) fn request_for(name: &str, args: &Map<String, Value>) -> Result<Call, String> {
    let get = |path: String| Ok((Method::GET, path, None));
    let app = |args: &Map<String, Value>, command: Value| -> Result<Call, String> {
        Ok((
            Method::POST,
            format!("/apps/{}/command", int(args, "app_id")?),
            Some(command),
        ))
    };
    match name {
        "search" => get(format!(
            "/search{}",
            query(&[
                ("q", Some(&json!(string(args, "query")?))),
                ("limit", args.get("limit"))
            ])
        )),
        "get_title" => get(format!("/items/{}", int(args, "id")?)),
        "list_libraries" => get("/libraries".into()),
        "browse_library" => get(format!(
            "/libraries/{}/items{}",
            int(args, "library_id")?,
            query(&[
                ("q", args.get("query")),
                ("unwatched", args.get("unwatched")),
                ("genre", args.get("genre")),
                ("sort", args.get("sort")),
                ("limit", args.get("limit"))
            ])
        )),
        "home" => get(format!(
            "/home{}",
            query(&[("sections", args.get("sections"))])
        )),
        "list_playlists" => get("/playlists".into()),
        "create_playlist" => Ok((
            Method::POST,
            "/playlists".into(),
            Some(json!({ "name": string(args, "name")?, "description": args.get("description") })),
        )),
        "add_to_playlist" => Ok((
            Method::POST,
            format!("/playlists/{}/items", int(args, "playlist_id")?),
            Some(json!({ "item_ids": args.get("item_ids").cloned().unwrap_or(json!([])) })),
        )),
        "find_to_request" => get(format!(
            "/requests/search{}",
            query(&[
                ("kind", Some(&json!(string(args, "kind")?))),
                ("q", Some(&json!(string(args, "query")?)))
            ])
        )),
        "request_title" => Ok((
            Method::POST,
            "/requests".into(),
            Some(json!({
            "kind": string(args, "kind")?, "provider_id": string(args, "provider_id")?, "message": args.get("message") })),
        )),
        "list_requests" => get(format!(
            "/requests{}",
            query(&[("scope", args.get("scope"))])
        )),
        "follow_title" => Ok((
            Method::POST,
            "/wanted".into(),
            Some(json!({
            "library_id": int(args, "library_id")?, "kind": string(args, "kind")?, "provider_id": string(args, "provider_id")? })),
        )),
        "list_wanted" => get(format!("/wanted{}", query(&[("kind", args.get("kind"))]))),
        "list_downloads" => get("/downloads".into()),
        "add_download" => Ok((
            Method::POST,
            "/downloads".into(),
            Some(json!({ "link": string(args, "link")?, "library_id": args.get("library_id") })),
        )),
        "scan_library" => Ok((
            Method::POST,
            format!("/libraries/{}/scan", int(args, "library_id")?),
            None,
        )),
        "server_status" => get("/health".into()),
        "list_apps" => get("/apps".into()),
        "app_navigate" => app(
            args,
            json!({ "type": "navigate", "path": string(args, "path")? }),
        ),
        "app_command" => app(
            args,
            json!({ "type": "say", "text": string(args, "text")? }),
        ),
        "app_player" => {
            let command = string(args, "command")?;
            let mut body = json!({ "type": "player", "command": command });
            if let Some(value) = args.get("value").and_then(Value::as_f64) {
                match command {
                    "seek" => body["position"] = json!(value),
                    "volume" => body["level"] = json!(value),
                    // A queue index is whole: 2.0 is 2.
                    _ => body["index"] = json!(value.max(0.0) as u64),
                }
            }
            app(args, body)
        }
        "app_action" => app(
            args,
            json!({ "type": "action", "id": string(args, "action_id")? }),
        ),
        "api_call" => {
            let method = string(args, "method")?.to_ascii_uppercase();
            let method = match method.as_str() {
                "GET" | "POST" | "PUT" | "PATCH" | "DELETE" => {
                    Method::from_bytes(method.as_bytes()).expect("known method")
                }
                _ => return Err("method must be GET, POST, PUT, PATCH or DELETE".into()),
            };
            let path = string(args, "path")?;
            let path = path.strip_prefix(PREFIX).unwrap_or(path);
            // One API path, its query given apart: no way out of /api/v1.
            if !path.starts_with('/')
                || path.contains("..")
                || path.contains("//")
                || path.contains(['?', '#', '\\'])
            {
                return Err("path must be an API path like /libraries/3/items, query apart".into());
            }
            let pairs: Vec<(&str, Option<&Value>)> = args
                .get("query")
                .and_then(Value::as_object)
                .map(|q| q.iter().map(|(k, v)| (k.as_str(), Some(v))).collect())
                .unwrap_or_default();
            Ok((
                method,
                format!("{path}{}", query(&pairs)),
                args.get("body").cloned(),
            ))
        }
        _ => Err(format!("unknown tool {name}")),
    }
}

/// Runs a tool: its API call, answered as the response's JSON (or the problem it met).
async fn call(
    inner: &Router,
    token: &str,
    name: &str,
    args: &Map<String, Value>,
) -> Result<String, String> {
    if name == "api_operations" {
        return Ok(operations(args.get("tag").and_then(Value::as_str)));
    }
    let (method, path, body) = request_for(name, args)?;
    run(inner, token, method, &path, body).await
}

/// Calls the API at `path` (under `/api/v1`, with its query) as the holder of `token`: the
/// response's JSON, or the problem it met.
pub(crate) async fn run(
    inner: &Router,
    token: &str,
    method: Method,
    path: &str,
    body: Option<Value>,
) -> Result<String, String> {
    // Not through the server's request log (it's called in-process): what an agent changed says so
    // here, by path only (a query or a body may hold private text).
    let changes = method != Method::GET;
    let asked = path.split('?').next().unwrap_or(path).to_owned();
    let verb = method.clone();
    let mut request = Request::builder()
        .method(method)
        .uri(format!("{PREFIX}{path}"))
        .header(header::AUTHORIZATION, format!("Bearer {token}"));
    let body = match body {
        Some(body) => {
            request = request.header(header::CONTENT_TYPE, "application/json");
            Body::from(body.to_string())
        }
        None => Body::empty(),
    };
    let request = request
        .body(body)
        .map_err(|e| format!("bad request: {e}"))?;
    let response = inner
        .clone()
        .oneshot(request)
        .await
        .map_err(|e| format!("{e}"))?;
    let status = response.status();
    if changes {
        tracing::info!(method = %verb, path = asked, status = status.as_u16(), "agent request");
    }
    // Answers are capped: an agent reads them whole.
    let bytes = axum::body::to_bytes(response.into_body(), 4 << 20)
        .await
        .map_err(|_| "the answer is too large: ask for less (limit, filters)".to_string())?;
    let text = String::from_utf8_lossy(&bytes).into_owned();
    if status.is_success() {
        Ok(if text.is_empty() {
            format!("done ({status})")
        } else {
            text
        })
    } else {
        Err(format!("{status}: {text}"))
    }
}

/// One line per API operation: `METHOD path — summary`.
pub(crate) fn operations(tag: Option<&str>) -> String {
    let doc: Value = serde_json::from_str(&crate::api::openapi_document()).unwrap_or_default();
    let mut lines = Vec::new();
    for (path, ops) in doc["paths"].as_object().into_iter().flatten() {
        for (method, op) in ops.as_object().into_iter().flatten() {
            let tags: Vec<&str> = op["tags"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .collect();
            if tag.is_some_and(|t| !tags.contains(&t)) {
                continue;
            }
            let summary = op["summary"]
                .as_str()
                .or(op["description"].as_str())
                .unwrap_or_default();
            let path = path.strip_prefix(PREFIX).unwrap_or(path);
            lines.push(format!("{} {path} — {summary}", method.to_uppercase()));
        }
    }
    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn api_call_stays_inside_the_api() {
        let args = |path: &str| {
            json!({ "method": "GET", "path": path })
                .as_object()
                .cloned()
                .unwrap()
        };
        for bad in ["libraries", "/../ui", "//evil", "/a?b=1", "/a#x", "/a\\b"] {
            assert!(request_for("api_call", &args(bad)).is_err(), "{bad}");
        }
        let (_, path, _) = request_for("api_call", &args("/api/v1/libraries")).unwrap();
        assert_eq!(path, "/libraries");
        let with_query = json!({ "method": "get", "path": "/search", "query": { "q": "a b&c" } });
        let (method, path, _) = request_for("api_call", with_query.as_object().unwrap()).unwrap();
        assert_eq!(
            (method, path.as_str()),
            (Method::GET, "/search?q=a%20b%26c")
        );
    }

    #[test]
    fn ids_must_be_numbers() {
        let args = json!({ "id": "1/../users" });
        assert!(request_for("get_title", args.as_object().unwrap()).is_err());
    }

    #[test]
    fn every_listed_tool_is_handled() {
        for tool in tools() {
            let name = tool["name"].as_str().unwrap();
            let unknown = request_for(name, &Map::new())
                .err()
                .is_some_and(|e| e.starts_with("unknown tool"));
            assert!(!unknown || name == "api_operations", "{name}");
        }
    }
}
