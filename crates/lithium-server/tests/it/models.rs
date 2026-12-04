//! AI models: set up by admins, keys kept sealed, tested against the service.

use crate::common;

use axum::Router;
use axum::http::{HeaderMap, Method, StatusCode};
use axum::response::IntoResponse;
use axum::routing::post;
use common::{call, create_user, json, setup_owner};
use lithium_server::build_router;
use serde_json::{Value, json};

/// A stand-in for the services: Anthropic answers with the right key; the OpenAI side refuses
/// structured output (an older server), then answers in a code fence; a third says the key is wrong.
async fn stub() -> String {
    let app = Router::new()
        .route(
            "/anthropic/v1/messages",
            post(|headers: HeaderMap, axum::Json(body): axum::Json<Value>| async move {
                if headers.get("x-api-key").and_then(|k| k.to_str().ok()) != Some("sk-good") {
                    return (StatusCode::UNAUTHORIZED, axum::Json(json!({ "type": "error", "error": { "type": "authentication_error", "message": "invalid x-api-key" } }))).into_response();
                }
                assert_eq!(body["output_config"]["format"]["type"], "json_schema");
                axum::Json(json!({ "stop_reason": "end_turn", "content": [{ "type": "text", "text": "{\"ok\":true}" }] })).into_response()
            }),
        )
        .route(
            "/old/chat/completions",
            post(|axum::Json(body): axum::Json<Value>| async move {
                if body.get("response_format").is_some() {
                    return (StatusCode::BAD_REQUEST, axum::Json(json!({ "error": { "message": "response_format unsupported" } }))).into_response();
                }
                axum::Json(json!({ "choices": [{ "message": { "content": "```json\n{\"ok\": true}\n```" } }] })).into_response()
            }),
        )
        .route(
            "/refusing/v1/messages",
            post(|| async { axum::Json(json!({ "stop_reason": "refusal", "content": [] })) }),
        );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(axum::serve(listener, app).into_future());
    base
}

#[tokio::test]
async fn admins_set_up_models_and_keys_stay_sealed() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;
    let (_, member) = create_user(&app, &token, "member", "user").await;

    assert_eq!(
        call(&app, Method::GET, "/api/v1/models", Some(&member), None)
            .await
            .status(),
        StatusCode::FORBIDDEN
    );
    // A hosted service needs a key; an address must be http(s); a name is required.
    for bad in [
        json!({ "name": "Claude", "kind": "anthropic", "model": "claude-opus-5-5" }),
        json!({ "name": "Mine", "kind": "openai_compatible", "endpoint": "ftp://x", "model": "m" }),
        json!({ "name": "Azure", "kind": "azure", "model": "gpt", "api_key": "k" }),
        json!({ "name": " ", "kind": "ollama", "model": "llama3.2" }),
    ] {
        assert_eq!(
            call(
                &app,
                Method::POST,
                "/api/v1/models",
                Some(&token),
                Some(bad.clone())
            )
            .await
            .status(),
            StatusCode::BAD_REQUEST,
            "{bad}"
        );
    }

    let created = call(&app, Method::POST, "/api/v1/models", Some(&token), Some(json!({ "name": "Claude", "kind": "anthropic", "model": "claude-opus-5-5", "api_key": "sk-secret-123" }))).await;
    assert_eq!(created.status(), StatusCode::CREATED);
    let claude = json(created).await;
    assert_eq!(claude["endpoint"], "https://api.anthropic.com");
    assert_eq!(claude["key_set"], true);
    let local = json(
        call(
            &app,
            Method::POST,
            "/api/v1/models",
            Some(&token),
            Some(json!({ "name": "Local", "kind": "ollama", "model": "llama3.2" })),
        )
        .await,
    )
    .await;
    assert_eq!(local["endpoint"], "http://localhost:11434/v1");
    assert_eq!(local["key_set"], false);

    let listed = call(&app, Method::GET, "/api/v1/models", Some(&token), None).await;
    let text = common::text(listed).await;
    assert!(
        !text.contains("sk-secret-123"),
        "the key is never sent back: {text}"
    );
    let stored: String = sqlx::query_scalar("SELECT api_key FROM ai_models WHERE name = 'Claude'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert!(!stored.contains("sk-secret"), "sealed at rest");

    // Saved without a key, the key stays.
    let id = claude["id"].as_i64().unwrap();
    let renamed = json(
        call(
            &app,
            Method::PUT,
            &format!("/api/v1/models/{id}"),
            Some(&token),
            Some(json!({ "name": "Claude Opus", "kind": "anthropic", "model": "claude-opus-5-5" })),
        )
        .await,
    )
    .await;
    assert_eq!(renamed["name"], "Claude Opus");
    assert_eq!(renamed["key_set"], true);

    // Chosen for matching, then removed: none is chosen.
    call(
        &app,
        Method::PUT,
        "/api/v1/matches/ai",
        Some(&token),
        Some(json!({ "model_id": id })),
    )
    .await;
    assert_eq!(
        json(call(&app, Method::GET, "/api/v1/matches/ai", Some(&token), None).await).await["model_id"],
        id
    );
    assert_eq!(
        call(
            &app,
            Method::DELETE,
            &format!("/api/v1/models/{id}"),
            Some(&token),
            None
        )
        .await
        .status(),
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        json(call(&app, Method::GET, "/api/v1/matches/ai", Some(&token), None).await).await["model_id"],
        Value::Null
    );
    assert_eq!(
        call(
            &app,
            Method::PUT,
            "/api/v1/matches/ai",
            Some(&token),
            Some(json!({ "model_id": id }))
        )
        .await
        .status(),
        StatusCode::BAD_REQUEST
    );
}

#[tokio::test]
async fn testing_a_model_reports_what_the_service_says() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;
    let base = stub().await;
    let tested = |body: Value| {
        let app = app.clone();
        let token = token.clone();
        async move {
            let model = json(
                call(
                    &app,
                    Method::POST,
                    "/api/v1/models",
                    Some(&token),
                    Some(body),
                )
                .await,
            )
            .await;
            let uri = format!("/api/v1/models/{}/test", model["id"]);
            json(call(&app, Method::POST, &uri, Some(&token), None).await).await
        }
    };
    let good = tested(json!({ "name": "A", "kind": "anthropic", "endpoint": format!("{base}/anthropic"), "model": "claude-opus-5-5", "api_key": "sk-good" })).await;
    assert_eq!(good, json!({ "ok": true, "message": null }));
    let wrong = tested(json!({ "name": "B", "kind": "anthropic", "endpoint": format!("{base}/anthropic"), "model": "claude-opus-5-5", "api_key": "sk-bad-key" })).await;
    assert_eq!(wrong["ok"], false);
    let message = wrong["message"].as_str().unwrap();
    assert!(
        message.contains("401") && message.contains("invalid x-api-key"),
        "{message}"
    );
    assert!(!message.contains("sk-bad-key"));
    let old = tested(json!({ "name": "C", "kind": "openai_compatible", "endpoint": format!("{base}/old"), "model": "m" })).await;
    assert_eq!(old["ok"], true, "{old}");
    let refusing = tested(json!({ "name": "D", "kind": "anthropic", "endpoint": format!("{base}/refusing"), "model": "claude-opus-5-5", "api_key": "k" })).await;
    assert_eq!(refusing["message"], "the model declined");
    let down = tested(json!({ "name": "E", "kind": "ollama", "endpoint": "http://127.0.0.1:9/v1", "model": "llama3.2" })).await;
    assert_eq!(down["ok"], false);
    assert!(
        down["message"].as_str().unwrap().contains("can't reach"),
        "{down}"
    );
}
