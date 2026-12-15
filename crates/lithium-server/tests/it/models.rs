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
                // The tool check: it calls the tool it's given.
                if body.get("tools").is_some() {
                    return axum::Json(json!({ "stop_reason": "tool_use", "content": [{ "type": "tool_use", "id": "t1", "name": "ok", "input": {} }], "usage": { "input_tokens": 10, "output_tokens": 5 } })).into_response();
                }
                assert_eq!(body["output_config"]["format"]["type"], "json_schema");
                axum::Json(json!({ "stop_reason": "end_turn", "content": [{ "type": "text", "text": "{\"ok\":true}" }], "usage": { "input_tokens": 1000, "output_tokens": 200 } })).into_response()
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
            "/anthropic/v1/models",
            axum::routing::get(|headers: HeaderMap| async move {
                if headers.get("x-api-key").and_then(|k| k.to_str().ok()) != Some("sk-good") {
                    return (StatusCode::UNAUTHORIZED, axum::Json(json!({ "error": { "message": "invalid x-api-key" } }))).into_response();
                }
                axum::Json(json!({ "data": [
                    { "id": "claude-opus-5-5", "display_name": "Claude Opus 5.5" },
                    { "id": "claude-haiku-5-5", "display_name": "Claude Haiku 5.5" },
                ] }))
                .into_response()
            }),
        )
        .route(
            "/old/models",
            axum::routing::get(|| async {
                axum::Json(json!({ "data": [
                    { "id": "text-embedding-3-small" },
                    { "id": "zeta-chat" },
                    { "id": "alpha-chat" },
                    { "id": "whisper-1" },
                ] }))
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
    assert_eq!(
        good,
        json!({ "ok": true, "tools_ok": true, "message": null })
    );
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
    // It answers in words, never calling the tool: not for the assistant.
    assert_eq!(old["tools_ok"], false, "{old}");
    let refusing = tested(json!({ "name": "D", "kind": "anthropic", "endpoint": format!("{base}/refusing"), "model": "claude-opus-5-5", "api_key": "k" })).await;
    assert_eq!(refusing["message"], "the model declined");
    let down = tested(json!({ "name": "E", "kind": "ollama", "endpoint": "http://127.0.0.1:9/v1", "model": "llama3.2" })).await;
    assert_eq!(down["ok"], false);
    assert!(
        down["message"].as_str().unwrap().contains("can't reach"),
        "{down}"
    );
}

#[tokio::test]
async fn a_service_lists_the_models_it_offers() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;
    let base = stub().await;
    let catalog = |body: Value| {
        let app = app.clone();
        let token = token.clone();
        async move {
            json(
                call(
                    &app,
                    Method::POST,
                    "/api/v1/models/catalog",
                    Some(&token),
                    Some(body),
                )
                .await,
            )
            .await
        }
    };
    // Claude's, in its order, with their names.
    let claude = catalog(json!({ "kind": "anthropic", "endpoint": format!("{base}/anthropic"), "api_key": "sk-good" })).await;
    assert_eq!(
        claude,
        json!({ "models": [{ "id": "claude-opus-5-5", "name": "Claude Opus 5.5" }, { "id": "claude-haiku-5-5", "name": "Claude Haiku 5.5" }], "error": null })
    );
    // A saved model's key works too; a wrong key says why.
    let saved = json(call(&app, Method::POST, "/api/v1/models", Some(&token), Some(json!({ "name": "C", "kind": "anthropic", "endpoint": format!("{base}/anthropic"), "model": "claude-opus-5-5", "api_key": "sk-good" }))).await).await;
    let by_saved_key = catalog(json!({ "kind": "anthropic", "endpoint": format!("{base}/anthropic"), "model_id": saved["id"] })).await;
    assert_eq!(by_saved_key["models"].as_array().unwrap().len(), 2);
    let wrong = catalog(json!({ "kind": "anthropic", "endpoint": format!("{base}/anthropic"), "api_key": "sk-nope" })).await;
    assert!(
        wrong["error"]
            .as_str()
            .unwrap()
            .contains("invalid x-api-key"),
        "{wrong}"
    );
    // OpenAI-style: only chat models, in order.
    let other =
        catalog(json!({ "kind": "openai_compatible", "endpoint": format!("{base}/old") })).await;
    assert_eq!(
        other["models"],
        json!([{ "id": "alpha-chat", "name": "alpha-chat" }, { "id": "zeta-chat", "name": "zeta-chat" }])
    );
    // No key yet, or Azure: typed by hand.
    let keyless = catalog(json!({ "kind": "openai" })).await;
    assert_eq!(keyless["error"], "enter the API key to see its models");
    let azure = catalog(
        json!({ "kind": "azure", "endpoint": "https://x.openai.azure.com", "api_key": "k" }),
    )
    .await;
    assert!(azure["error"].as_str().unwrap().contains("Azure"));
}

#[tokio::test]
async fn a_model_says_what_it_spent() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;
    let base = stub().await;
    let model = json(
        call(
            &app,
            Method::POST,
            "/api/v1/models",
            Some(&token),
            Some(json!({ "name": "Claude", "kind": "anthropic", "endpoint": format!("{base}/anthropic"), "model": "claude-opus-5-5", "api_key": "sk-good", "price_input": 4.0, "price_output": 20.0 })),
        )
        .await,
    )
    .await;
    assert_eq!(
        model["this_month"],
        json!({ "calls": 0, "input_tokens": 0, "output_tokens": 0, "cost": 0.0 })
    );
    let id = model["id"].as_i64().unwrap();
    for _ in 0..2 {
        call(
            &app,
            Method::POST,
            &format!("/api/v1/models/{id}/test"),
            Some(&token),
            None,
        )
        .await;
    }
    let listed = json(call(&app, Method::GET, "/api/v1/models", Some(&token), None).await).await;
    let spend = &listed[0]["this_month"];
    assert_eq!(
        (
            spend["calls"].as_i64(),
            spend["input_tokens"].as_i64(),
            spend["output_tokens"].as_i64()
        ),
        // Each test is two calls: the answer (1,000 in, 200 out), then the tool check (10, 5).
        (Some(4), Some(2020), Some(410))
    );
    // 2,020 in at $4 and 410 out at $20 per million: $0.01628.
    assert!(
        (spend["cost"].as_f64().unwrap() - 0.01628).abs() < 1e-9,
        "{spend}"
    );
    assert_eq!(listed[0]["all_time"]["calls"], 4);

    // Without prices, tokens only; a price out of range is refused.
    let unpriced = json!({ "name": "Claude", "kind": "anthropic", "endpoint": format!("{base}/anthropic"), "model": "claude-opus-5-5" });
    let updated = json(
        call(
            &app,
            Method::PUT,
            &format!("/api/v1/models/{id}"),
            Some(&token),
            Some(unpriced),
        )
        .await,
    )
    .await;
    assert_eq!(updated["this_month"]["cost"], Value::Null);
    assert_eq!(updated["this_month"]["calls"], 4);
    let wrong = json!({ "name": "Claude", "kind": "anthropic", "model": "m", "price_input": -1.0, "price_output": 1.0 });
    assert_eq!(
        call(
            &app,
            Method::PUT,
            &format!("/api/v1/models/{id}"),
            Some(&token),
            Some(wrong)
        )
        .await
        .status(),
        StatusCode::BAD_REQUEST
    );

    // Removed, its counts go with it.
    call(
        &app,
        Method::DELETE,
        &format!("/api/v1/models/{id}"),
        Some(&token),
        None,
    )
    .await;
    let left: i64 = sqlx::query_scalar("SELECT count(*) FROM ai_usage")
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(left, 0);
}
