//! Local AI models: downloaded by an admin, added to the AI models, run by the server's
//! llama-server (here a stand-in, through `LITHIUM_LOCAL_AI_URL`), removed with their file.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use axum::Router;
use axum::http::{HeaderMap, Method, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use lithium_server::build_router;
use serde_json::{Value, json};

use crate::common::{self, call, create_user};

/// Hugging Face and llama-server in router mode, as far as Lithium asks them.
async fn stand_in() -> String {
    let loaded = Arc::new(AtomicBool::new(false));
    let authorized = |headers: &HeaderMap| {
        headers.get("authorization").and_then(|v| v.to_str().ok()) == Some("Bearer k")
    };
    let models = {
        let loaded = Arc::clone(&loaded);
        move |headers: HeaderMap| async move {
            if !authorized(&headers) {
                return StatusCode::UNAUTHORIZED.into_response();
            }
            let value = if loaded.load(Ordering::SeqCst) {
                "loaded"
            } else {
                "unloaded"
            };
            axum::Json(json!({ "data": [{ "id": "tiny", "status": { "value": value } }] }))
                .into_response()
        }
    };
    let load = {
        let loaded = Arc::clone(&loaded);
        move |axum::Json(body): axum::Json<Value>| async move {
            assert_eq!(body["model"], "tiny");
            loaded.store(true, Ordering::SeqCst);
            axum::Json(json!({ "success": true }))
        }
    };
    let chat = {
        let loaded = Arc::clone(&loaded);
        move |headers: HeaderMap, axum::Json(body): axum::Json<Value>| async move {
            assert!(authorized(&headers) && loaded.load(Ordering::SeqCst));
            assert_eq!(body["model"], "tiny");
            if body.get("tools").is_some() {
                return axum::Json(
                    json!({ "choices": [{ "finish_reason": "tool_calls", "message": {
                    "tool_calls": [{ "id": "t1", "type": "function", "function": { "name": "ok", "arguments": "{}" } }] } }] }),
                );
            }
            axum::Json(
                json!({ "choices": [{ "finish_reason": "stop", "message": { "content": "{\"ok\":true}" } }],
                "usage": { "prompt_tokens": 10, "completion_tokens": 2 } }),
            )
        }
    };
    let app = Router::new()
        .route(
            "/org/tiny-GGUF/resolve/main/tiny.gguf",
            get(|| async { [b"GGUF".as_slice(), &[7u8; 100]].concat() }),
        )
        .route(
            "/org/tiny-GGUF/resolve/main/page.gguf",
            get(|| async { "<html>not a model</html>" }),
        )
        .route("/v1/models", get(models))
        .route("/models/load", post(load))
        .route("/v1/chat/completions", post(chat));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(axum::serve(listener, app).into_future());
    base
}

#[tokio::test]
async fn admins_download_a_model_the_server_runs_then_remove_it() {
    let base = stand_in().await;
    // SAFETY: nextest runs each test in its own process; nothing else reads these yet.
    unsafe {
        std::env::set_var("LITHIUM_LOCAL_AI_URL", &base);
        std::env::set_var("LITHIUM_LOCAL_AI_KEY", "k");
    }
    let dir = tempfile::tempdir().unwrap();
    let providers = lithium_server::metadata::ProviderUrls {
        hugging_face: base.clone(),
        ..common::offline_providers()
    };
    let state = lithium_server::AppState::open_with(dir.path(), providers)
        .await
        .unwrap();
    let app = build_router(state.clone(), None);
    let token = common::setup_owner(&app).await;
    let send = |method: Method, uri: &str, body: Option<Value>| {
        let (app, token, uri) = (app.clone(), token.clone(), uri.to_owned());
        async move {
            let response = call(&app, method, &uri, Some(&token), body).await;
            let status = response.status();
            let text = common::text(response).await;
            (status, serde_json::from_str(&text).unwrap_or(Value::Null))
        }
    };

    let (_, person) = create_user(&app, &token, "sam", "user").await;
    let refused = call(
        &app,
        Method::GET,
        "/api/v1/models/local",
        Some(&person),
        None,
    )
    .await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN, "admins only");

    let (_, local) = send(Method::GET, "/api/v1/models/local", None).await;
    assert_eq!(local["supported"], true);
    assert_eq!(local["catalog"].as_array().unwrap().len(), 5);
    assert!(local["memory_bytes"].as_u64().unwrap() > 0);
    assert_eq!(local["loaded"], Value::Null);

    // Its page address on Hugging Face: downloaded, checked, added to the AI models.
    let page = format!("{base}/org/tiny-GGUF/blob/main/tiny.gguf");
    let (status, started) = send(
        Method::POST,
        "/api/v1/models/local",
        Some(json!({ "url": page })),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED, "{started}");
    assert_eq!(started["job"], "local-model:tiny.gguf");
    let model = wait_for(&send, |models| {
        models
            .as_array()
            .unwrap()
            .iter()
            .find(|m| m["kind"] == "local")
            .cloned()
    })
    .await;
    assert_eq!(model["name"], "tiny");
    assert_eq!(model["model"], "tiny");
    assert!(dir.path().join("models/tiny.gguf").is_file());
    assert!(!dir.path().join("models/tiny.gguf.part").exists());
    let (status, _) = send(
        Method::POST,
        "/api/v1/models/local",
        Some(json!({ "url": page })),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "already downloaded");

    // Asked like any model: loaded first, then answering, tools included.
    let id = model["id"].as_i64().unwrap();
    let (_, tested) = send(Method::POST, &format!("/api/v1/models/{id}/test"), None).await;
    assert_eq!(
        tested,
        json!({ "ok": true, "tools_ok": true, "message": null })
    );
    let (_, local) = send(Method::GET, "/api/v1/models/local", None).await;
    assert_eq!(local["loaded"], id);

    // Only downloads add one; its name and sharing change, its service doesn't.
    let (status, _) = send(
        Method::POST,
        "/api/v1/models",
        Some(json!({ "name": "x", "kind": "local", "model": "tiny" })),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, renamed) = send(
        Method::PUT,
        &format!("/api/v1/models/{id}"),
        Some(json!({ "name": "Tiny", "kind": "openai", "model": "gpt", "for_everyone": true })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{renamed}");
    assert_eq!(
        (
            renamed["name"].as_str(),
            renamed["kind"].as_str(),
            renamed["for_everyone"].as_bool()
        ),
        (Some("Tiny"), Some("local"), Some(true))
    );

    // A page that isn't a model: the download fails, says why, and leaves nothing.
    let wrong = format!("{base}/org/tiny-GGUF/resolve/main/page.gguf");
    send(
        Method::POST,
        "/api/v1/models/local",
        Some(json!({ "url": wrong })),
    )
    .await;
    let failed = wait_for_local(&send, |local| {
        local["downloads"]
            .as_array()
            .unwrap()
            .iter()
            .find(|d| d["error"].is_string())
            .cloned()
    })
    .await;
    assert!(
        failed["error"].as_str().unwrap().contains("GGUF"),
        "{failed}"
    );
    assert!(!dir.path().join("models/page.gguf.part").exists());
    let (status, _) = send(
        Method::DELETE,
        "/api/v1/models/local/downloads/page.gguf",
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (_, local) = send(Method::GET, "/api/v1/models/local", None).await;
    assert_eq!(local["downloads"], json!([]));

    // Addresses elsewhere are refused.
    let (status, _) = send(
        Method::POST,
        "/api/v1/models/local",
        Some(json!({ "url": "https://example.com/org/m/resolve/main/m.gguf" })),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // Removed: the model and its file.
    let (status, _) = send(Method::DELETE, &format!("/api/v1/models/{id}"), None).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert!(!dir.path().join("models/tiny.gguf").exists());
    let (_, models) = send(Method::GET, "/api/v1/models", None).await;
    assert_eq!(models, json!([]));
}

async fn wait_for<F, Fut>(send: &F, found: impl Fn(&Value) -> Option<Value>) -> Value
where
    F: Fn(Method, &str, Option<Value>) -> Fut,
    Fut: std::future::Future<Output = (StatusCode, Value)>,
{
    for _ in 0..100 {
        let (_, models) = send(Method::GET, "/api/v1/models", None).await;
        if let Some(model) = found(&models) {
            return model;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    panic!("never came");
}

async fn wait_for_local<F, Fut>(send: &F, found: impl Fn(&Value) -> Option<Value>) -> Value
where
    F: Fn(Method, &str, Option<Value>) -> Fut,
    Fut: std::future::Future<Output = (StatusCode, Value)>,
{
    for _ in 0..100 {
        let (_, local) = send(Method::GET, "/api/v1/models/local", None).await;
        if let Some(found) = found(&local) {
            return found;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    panic!("never came");
}
