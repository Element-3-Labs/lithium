//! The assistant: models people may use, the tool loop with the asker's own permissions, the
//! checked answer (tiles and buttons), the step cap, and "Previously on" recaps.

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use crate::common;

use axum::Router;
use axum::http::{Method, StatusCode};
use axum::routing::post;
use common::{call, create_user, json, setup_owner};
use lithium_server::build_router;
use serde_json::{Value, json};

/// A stand-in model speaking OpenAI's chat completions, scripted by what it's asked:
/// - "horror": finds horror movies with `find_titles`, then answers with what came back plus
///   item 103 (a title the asker can't see) and a `follow` button (admins only);
/// - "in words": finds them too, then answers in markdown text without calling `answer`;
/// - "albums of Muse": reads the artist (201) with `get_title`, then shows the albums it holds;
/// - "loop": searches forever, until only `answer` is offered;
/// - a recap (structured output): checks it's never told the next episode, and recaps.
async fn stub(calls: Arc<AtomicUsize>) -> String {
    let app = Router::new().route(
        "/v1/chat/completions",
        post(move |axum::Json(body): axum::Json<Value>| {
            let calls = calls.clone();
            async move {
                calls.fetch_add(1, Ordering::SeqCst);
                let messages = body["messages"].as_array().unwrap();
                let system = messages[0]["content"].as_str().unwrap_or_default();
                if system.starts_with("You translate") {
                    // Each line in capitals; the first answer drops a line, to be asked again.
                    let lines: Vec<String> = serde_json::from_str(messages[1]["content"].as_str().unwrap()).unwrap();
                    let mut out: Vec<String> = lines.iter().map(|l| l.to_uppercase()).collect();
                    if calls.load(Ordering::SeqCst) == 1 {
                        out.pop();
                    }
                    let content = json!({ "lines": out }).to_string();
                    return axum::Json(json!({ "choices": [{ "message": { "content": content } }] }));
                }
                if body.get("response_format").is_some() {
                    let asked = messages.last().unwrap()["content"].as_str().unwrap();
                    assert!(asked.contains("The heist"), "{asked}");
                    assert!(!asked.contains("SPOILER"), "the next episode's story was sent");
                    return axum::Json(json!({ "choices": [{ "message": { "content": "{\"recap\":\"They planned a heist.\"}" } }] }));
                }
                let tools: Vec<&str> = body["tools"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .filter_map(|t| t["function"]["name"].as_str())
                    .collect();
                let first = messages[1]["content"].as_str().unwrap_or_default().to_owned();
                let last = messages.last().unwrap();
                let tool_call = |name: &str, args: Value| {
                    axum::Json(json!({ "choices": [{ "finish_reason": "tool_calls", "message": { "content": null,
                        "tool_calls": [{ "id": format!("c{}", messages.len()), "type": "function",
                            "function": { "name": name, "arguments": args.to_string() } }] } }],
                        "usage": { "prompt_tokens": 100, "completion_tokens": 10 } }))
                };
                if tools == ["answer"] {
                    return tool_call("answer", json!({ "reply": "That's all I found." }));
                }
                if first.contains("loop") {
                    return tool_call("search", json!({ "query": "anything" }));
                }
                if first.contains("albums of") {
                    if last["role"] == "user" {
                        return tool_call("get_title", json!({ "id": 201 }));
                    }
                    let artist: Value = serde_json::from_str(last["content"].as_str().unwrap()).unwrap();
                    let ids: Vec<i64> = artist["children"].as_array().unwrap().iter().filter_map(|a| a["id"].as_i64()).collect();
                    return tool_call("answer", json!({ "reply": "Your Muse albums.", "sections": [{ "title": "Muse", "item_ids": ids }] }));
                }
                if last["role"] == "user" {
                    return tool_call("find_titles", json!({ "kinds": ["movie"], "genres": ["Horror"] }));
                }
                // The tool's answer: the preview's items.
                let found: Value = serde_json::from_str(last["content"].as_str().unwrap()).unwrap();
                if first.contains("in words") {
                    let list: Vec<String> = found["items"].as_array().unwrap().iter().enumerate()
                        .map(|(n, i)| format!("{}. **{}** ({}) - scary", n + 1, i["title"].as_str().unwrap(), i["year"]))
                        .collect();
                    let content = format!("Here you go:\n\n{}\n\nEnjoy!", list.join("\n"));
                    return axum::Json(json!({ "choices": [{ "message": { "content": content } }] }));
                }
                let mut ids: Vec<i64> = found["items"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .filter_map(|i| i["id"].as_i64())
                    .collect();
                ids.push(103);
                tool_call(
                    "answer",
                    json!({
                        "reply": "Two scary ones.",
                        "sections": [{ "title": "Horror tonight", "item_ids": ids }],
                        "actions": [
                            { "kind": "play", "label": "Play", "item_ids": [ids[0]] },
                            { "kind": "follow", "label": "Get it", "media": "movie", "provider_id": "1", "library_id": 1 },
                            { "kind": "open", "label": "Elsewhere", "path": "//evil.example" },
                        ],
                    }),
                )
            }
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(axum::serve(listener, app).into_future());
    base
}

async fn sql(state: &lithium_server::AppState, statement: &str) {
    sqlx::query(sqlx::AssertSqlSafe(statement.to_owned()))
        .execute(&state.db)
        .await
        .unwrap();
}

#[tokio::test]
async fn the_assistant_answers_with_what_the_asker_may_see() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (sam_id, sam) = create_user(&app, &owner, "sam", "user").await;
    let calls = Arc::new(AtomicUsize::new(0));
    let base = stub(calls.clone()).await;

    // Two libraries; Sam sees only the first.
    for statement in [
        "INSERT INTO libraries (id, name, kind, created_at) VALUES (1, 'Movies', 'movies', 'x'), (2, 'Private', 'movies', 'x')",
        "INSERT INTO items (id, library_id, kind, title, sort_title, match_key, added_at, genres) VALUES
           (101, 1, 'movie', 'Alien', 'alien', 'alien', 'x', '[\"Horror\"]'),
           (102, 1, 'movie', 'The Thing', 'thing', 'thing', 'x', '[\"Horror\"]'),
           (104, 1, 'movie', 'Heat', 'heat', 'heat', 'x', '[\"Crime\"]'),
           (103, 2, 'movie', 'Hidden', 'hidden', 'hidden', 'x', '[\"Horror\"]')",
        "INSERT INTO items (id, library_id, kind, title, sort_title, match_key, added_at, parent_id) VALUES
           (201, 1, 'artist', 'Muse', 'muse', 'muse', 'x', NULL),
           (202, 1, 'album', 'Absolution', 'absolution', 'absolution', 'x', 201),
           (203, 1, 'album', 'Origin of Symmetry', 'origin', 'origin', 'x', 201)",
    ] {
        sql(&state, statement).await;
    }
    let grant = json!({ "library_ids": [1] });
    let uri = format!("/api/v1/users/{sam_id}/libraries");
    call(&app, Method::PUT, &uri, Some(&owner), Some(grant)).await;

    // No model yet: not available.
    let none = json(call(&app, Method::GET, "/api/v1/me/assistant", Some(&sam), None).await).await;
    assert_eq!(none["available"], false);

    // An admin's model on the server's network is fine; made the default for everyone.
    let model = json!({ "name": "Local", "kind": "openai_compatible", "endpoint": format!("{base}/v1"), "model": "m" });
    let created = call(
        &app,
        Method::POST,
        "/api/v1/models",
        Some(&owner),
        Some(model),
    )
    .await;
    assert_eq!(created.status(), StatusCode::CREATED);
    let model_id = json(created).await["id"].as_i64().unwrap();
    let settings = json!({ "enabled": true, "default_model": model_id });
    let saved = call(
        &app,
        Method::PUT,
        "/api/v1/assistant/settings",
        Some(&owner),
        Some(settings),
    )
    .await;
    assert_eq!(saved.status(), StatusCode::OK);
    let mine = json(call(&app, Method::GET, "/api/v1/me/assistant", Some(&sam), None).await).await;
    assert_eq!(
        (mine["available"].clone(), mine["effective"].clone()),
        (json!(true), json!(model_id))
    );

    // `spoken`, sent by older apps, is ignored.
    let ask =
        |text: &str| json!({ "messages": [{ "role": "user", "text": text }], "spoken": true });
    let answered = call(
        &app,
        Method::POST,
        "/api/v1/assistant",
        Some(&sam),
        Some(ask("a horror movie")),
    )
    .await;
    assert_eq!(answered.status(), StatusCode::OK);
    let answer = json(answered).await;
    assert_eq!(answer["reply"], "Two scary ones.");
    assert!(answer.get("said").is_none(), "nothing is said aloud");
    // Sam's horror movies as tiles; the hidden one the model named is left out.
    let titles: Vec<&str> = answer["sections"][0]["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["title"].as_str().unwrap())
        .collect();
    assert_eq!(titles.len(), 2, "{answer}");
    assert!(titles.contains(&"Alien") && titles.contains(&"The Thing"));
    // Play stays; Follow (admins only) and an address off the app are dropped.
    let kinds: Vec<&str> = answer["actions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a["kind"].as_str().unwrap())
        .collect();
    assert_eq!(kinds, ["play"]);
    // Its calls are counted on the model.
    let usage: i64 = sqlx::query_scalar("SELECT calls FROM ai_usage WHERE model_id = ?")
        .bind(model_id)
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(usage, 2);

    // An artist read with `get_title` comes with its albums.
    let albums = json(
        call(
            &app,
            Method::POST,
            "/api/v1/assistant",
            Some(&sam),
            Some(ask("albums of Muse")),
        )
        .await,
    )
    .await;
    let mut names: Vec<&str> = albums["sections"][0]["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["title"].as_str().unwrap())
        .collect();
    names.sort();
    assert_eq!(names, ["Absolution", "Origin of Symmetry"], "{albums}");

    // A model that lists its titles in words, without `answer`: they show as tiles, not as text.
    let worded = json(
        call(
            &app,
            Method::POST,
            "/api/v1/assistant",
            Some(&sam),
            Some(ask("in words")),
        )
        .await,
    )
    .await;
    let tiles: Vec<&str> = worded["sections"][0]["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["title"].as_str().unwrap())
        .collect();
    assert_eq!(tiles.len(), 2, "{worded}");
    assert_eq!(worded["reply"], "Enjoy!");

    // A model that never stops searching gets 8 rounds, then only `answer`.
    calls.store(0, Ordering::SeqCst);
    let looped = json(
        call(
            &app,
            Method::POST,
            "/api/v1/assistant",
            Some(&sam),
            Some(ask("loop")),
        )
        .await,
    )
    .await;
    assert_eq!(looped["reply"], "That's all I found.");
    assert_eq!(calls.load(Ordering::SeqCst), 9);

    // Turned off for everyone: a plain refusal.
    let off = json!({ "enabled": false, "default_model": model_id });
    call(
        &app,
        Method::PUT,
        "/api/v1/assistant/settings",
        Some(&owner),
        Some(off),
    )
    .await;
    let refused = call(
        &app,
        Method::POST,
        "/api/v1/assistant",
        Some(&sam),
        Some(ask("a horror movie")),
    )
    .await;
    assert_eq!(refused.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn people_bring_their_own_models_for_themselves_only() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (_, sam) = create_user(&app, &owner, "sam", "user").await;

    // A person's model can't point the server at its own network; an admin's can.
    let local = json!({ "name": "Mine", "kind": "ollama", "endpoint": "http://127.0.0.1:11434/v1", "model": "m" });
    let refused = call(
        &app,
        Method::POST,
        "/api/v1/me/models",
        Some(&sam),
        Some(local.clone()),
    )
    .await;
    assert_eq!(refused.status(), StatusCode::BAD_REQUEST);
    let admins = call(
        &app,
        Method::POST,
        "/api/v1/me/models",
        Some(&owner),
        Some(local),
    )
    .await;
    assert_eq!(admins.status(), StatusCode::CREATED);
    let owners_own = json(admins).await["id"].as_i64().unwrap();

    // Sam's own, on a public address: the key is sealed and never sent back.
    let hosted = json!({ "name": "My GPT", "kind": "openai_compatible", "endpoint": "https://203.0.113.5/v1",
        "model": "gpt", "api_key": "sk-sams-secret" });
    let created = call(
        &app,
        Method::POST,
        "/api/v1/me/models",
        Some(&sam),
        Some(hosted),
    )
    .await;
    assert_eq!(created.status(), StatusCode::CREATED);
    let sams = json(created).await;
    assert_eq!(sams["key_set"], true);
    let listed = call(&app, Method::GET, "/api/v1/me/models", Some(&sam), None).await;
    let listed = common::text(listed).await;
    assert!(!listed.contains("sk-sams-secret"));
    assert!(!listed.contains("Mine"), "someone else's model is listed");
    let sams_id = sams["id"].as_i64().unwrap();

    // Not among the server's models, nor usable by anyone else.
    let server = json(call(&app, Method::GET, "/api/v1/models", Some(&owner), None).await).await;
    assert_eq!(server.as_array().unwrap().len(), 0);
    for (token, id) in [(&owner, sams_id), (&sam, owners_own)] {
        let chosen = call(
            &app,
            Method::PATCH,
            "/api/v1/me/assistant",
            Some(token),
            Some(json!({ "model": id })),
        )
        .await;
        assert_eq!(chosen.status(), StatusCode::BAD_REQUEST);
        let other = call(
            &app,
            Method::DELETE,
            &format!("/api/v1/me/models/{id}"),
            Some(token),
            None,
        )
        .await;
        assert_eq!(other.status(), StatusCode::NOT_FOUND);
    }
    // Sam picks their own; it answers them.
    let chosen = json(
        call(
            &app,
            Method::PATCH,
            "/api/v1/me/assistant",
            Some(&sam),
            Some(json!({ "model": sams_id })),
        )
        .await,
    )
    .await;
    assert_eq!(chosen["effective"], sams_id);
    assert_eq!(chosen["available"], true);

    // A server model not marked for everyone isn't Sam's to choose.
    let server_model = json!({ "name": "Admins'", "kind": "ollama", "model": "m" });
    let id = json(
        call(
            &app,
            Method::POST,
            "/api/v1/models",
            Some(&owner),
            Some(server_model),
        )
        .await,
    )
    .await["id"]
        .clone();
    let chosen = call(
        &app,
        Method::PATCH,
        "/api/v1/me/assistant",
        Some(&sam),
        Some(json!({ "model": id })),
    )
    .await;
    assert_eq!(chosen.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn previously_on_recaps_what_was_watched_without_spoilers() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let calls = Arc::new(AtomicUsize::new(0));
    let base = stub(calls.clone()).await;
    let model = json!({ "name": "Local", "kind": "openai_compatible", "endpoint": format!("{base}/v1"), "model": "m" });
    let model_id = json(
        call(
            &app,
            Method::POST,
            "/api/v1/models",
            Some(&owner),
            Some(model),
        )
        .await,
    )
    .await["id"]
        .clone();
    call(
        &app,
        Method::PUT,
        "/api/v1/assistant/settings",
        Some(&owner),
        Some(json!({ "enabled": true, "default_model": model_id })),
    )
    .await;
    for statement in [
        "INSERT INTO libraries (id, name, kind, created_at) VALUES (1, 'Shows', 'shows', 'x')",
        "INSERT INTO items (id, library_id, kind, title, sort_title, match_key, added_at) VALUES (10, 1, 'show', 'Crew', 'crew', 'crew', 'x')",
        "INSERT INTO items (id, library_id, parent_id, kind, title, sort_title, match_key, added_at, index_number) VALUES (11, 1, 10, 'season', 'Season 1', 's1', 's1', 'x', 1)",
        "INSERT INTO items (id, library_id, parent_id, kind, title, sort_title, match_key, added_at, index_number, overview) VALUES
           (12, 1, 11, 'episode', 'Pilot', 'p', 'p', 'x', 1, 'They meet.'),
           (13, 1, 11, 'episode', 'Plan', 'q', 'q', 'x', 2, 'The heist is planned.'),
           (14, 1, 11, 'episode', 'Twist', 'r', 'r', 'x', 3, 'SPOILER: it was a trap.')",
        "INSERT INTO items (id, library_id, parent_id, kind, title, sort_title, match_key, added_at, index_number, overview) VALUES
           (20, 1, 10, 'season', 'Specials', 's0', 's0', 'x', 0, NULL),
           (21, 1, 20, 'episode', 'Behind the scenes', 'b', 'b', 'x', 1, 'SPOILER: how the trap was filmed.')",
        "INSERT INTO user_item_state (user_id, item_id, watched, last_played_at) SELECT id, 12, 1, '2026-01-01T00:00:00Z' FROM users",
        "INSERT INTO user_item_state (user_id, item_id, watched, last_played_at) SELECT id, 13, 1, '2026-01-02T00:00:00Z' FROM users",
        // In the middle of the next one: not watched, so not told.
        "INSERT INTO user_item_state (user_id, item_id, position, last_played_at) SELECT id, 14, 60, '2026-01-03T00:00:00Z' FROM users",
    ] {
        sql(&state, statement).await;
    }
    let ask = json!({ "item_id": 10, "language": "en" });
    let recap = json(
        call(
            &app,
            Method::POST,
            "/api/v1/assistant/recap",
            Some(&owner),
            Some(ask.clone()),
        )
        .await,
    )
    .await;
    assert_eq!(
        recap,
        json!({ "next_id": 14, "recap": "They planned a heist." })
    );
    // Written once: asked again, the model isn't.
    let again = json(
        call(
            &app,
            Method::POST,
            "/api/v1/assistant/recap",
            Some(&owner),
            Some(ask),
        )
        .await,
    )
    .await;
    assert_eq!(again["recap"], "They planned a heist.");
    assert_eq!(calls.load(Ordering::SeqCst), 1);
    // The show says when it was last played (its latest episode): what offers the recap.
    let show = json(call(&app, Method::GET, "/api/v1/items/10", Some(&owner), None).await).await;
    assert_eq!(show["last_played_at"], "2026-01-03T00:00:00Z");

    // The finale watched, the special never: a new recap, then kept.
    sql(
        &state,
        "UPDATE user_item_state SET watched = 1, position = 0 WHERE item_id = 14",
    )
    .await;
    sql(
        &state,
        "UPDATE items SET overview = 'They escape.' WHERE id = 14",
    )
    .await;
    for _ in 0..2 {
        let ask = json!({ "item_id": 10, "language": "en" });
        let uri = "/api/v1/assistant/recap";
        let last = json(call(&app, Method::POST, uri, Some(&owner), Some(ask)).await).await;
        assert_eq!(last["next_id"], Value::Null);
        assert_eq!(calls.load(Ordering::SeqCst), 2);
    }
}

/// A stand-in model that keeps what it's sent: "run <tool> <arguments>" calls that tool then
/// answers "done"; anything else gets an empty answer.
async fn recorder(seen: Arc<std::sync::Mutex<Vec<Value>>>) -> String {
    let app = Router::new().route(
        "/v1/chat/completions",
        post(move |axum::Json(body): axum::Json<Value>| {
            let seen = seen.clone();
            async move {
                let messages = body["messages"].as_array().unwrap();
                let last = messages.last().unwrap();
                let (name, args) = match last["content"].as_str().unwrap().strip_prefix("run ") {
                    Some(run) if last["role"] == "user" => run.split_once(' ').unwrap(),
                    _ if last["role"] == "tool" => ("answer", r#"{"reply":"done"}"#),
                    _ => ("answer", "{\"reply\": \"cut sho"),
                };
                let reply = json!({ "choices": [{ "message": { "content": null, "tool_calls": [
                    { "id": "c", "type": "function", "function": { "name": name, "arguments": args } }] } }] });
                seen.lock().unwrap().push(body);
                axum::Json(reply)
            }
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(axum::serve(listener, app).into_future());
    base
}

#[tokio::test]
async fn the_model_gets_the_page_the_household_and_what_failed() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (kid_id, kid) = create_user(&app, &owner, "kid", "user").await;
    let seen = Arc::new(std::sync::Mutex::new(Vec::new()));
    let base = recorder(seen.clone()).await;
    let model = json!({ "name": "Local", "kind": "openai_compatible", "endpoint": format!("{base}/v1"), "model": "m" });
    let uri = "/api/v1/models";
    let id =
        json(call(&app, Method::POST, uri, Some(&owner), Some(model)).await).await["id"].clone();
    let uri = "/api/v1/assistant/settings";
    let settings = json!({ "enabled": true, "default_model": id });
    call(&app, Method::PUT, uri, Some(&owner), Some(settings)).await;
    for statement in [
        "INSERT INTO libraries (id, name, kind, created_at) VALUES (1, 'All', 'shows', 'x')",
        "INSERT INTO items (id, library_id, parent_id, kind, title, sort_title, match_key, added_at, index_number, min_age, external_ids) VALUES
           (9, 1, NULL, 'movie', 'Heat', 'heat', 'heat', 'x', NULL, 17, '{\"tmdb\":\"949\"}'),
           (8, 1, NULL, 'movie', 'Up', 'up', 'up', 'x', NULL, 0, '{}'),
           (10, 1, NULL, 'show', 'Crew', 'crew', 'crew', 'x', NULL, 0, '{\"thetvdb\":\"77\"}'),
           (11, 1, 10, 'season', 'Season 2', 's2', 's2', 'x', 2, NULL, '{}'),
           (12, 1, 11, 'episode', 'Pilot', 'p', 'p', 'x', 5, NULL, '{}')",
        "INSERT INTO plays (user_id, item_id, started_at, updated_at, last_position, duration) SELECT 1, 9, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), 'x', 0, 1 FROM json_each('[' || substr(replace(hex(zeroblob(150)), '00', ',1'), 2) || ']')",
        "INSERT INTO plays (user_id, item_id, started_at, updated_at, last_position, duration) VALUES (1, 8, '2026-01-01T00:00:00Z', 'x', 0, 1)",
        "INSERT INTO downloads (info_hash, name, source, state, error, added_at) VALUES ('aa', 'Dusk.2001', 'magnet:', 'failed', 'the disk is full', 'x')",
    ] {
        sql(&state, statement).await;
    }
    let child = format!("UPDATE users SET profile_of = 1, max_age = 8 WHERE id = {kid_id}");
    sql(&state, &child).await;
    sql(
        &state,
        &format!("INSERT INTO library_access (user_id, library_id) VALUES ({kid_id}, 1)"),
    )
    .await;

    let ask = async |token: &str, text: &str, page: &str| {
        let body =
            json!({ "messages": [{ "role": "user", "text": text }], "context": { "page": page } });
        let status = call(
            &app,
            Method::POST,
            "/api/v1/assistant",
            Some(token),
            Some(body),
        )
        .await
        .status();
        let last = seen.lock().unwrap().last().unwrap()["messages"].clone();
        let system = last[0]["content"].as_str().unwrap().to_owned();
        let tool = last.as_array().unwrap().last().unwrap()["content"]
            .as_str()
            .unwrap()
            .to_owned();
        (status, system, tool)
    };
    // Pages named by a provider's id are told as the title here, as far as the asker may see it.
    let (status, system, _) = ask(&owner, "what is this?", "/title/tmdb-949").await;
    assert!(
        system.contains("The title on screen: Heat (id 9"),
        "{system}"
    );
    // An answer cut short says nothing: it's a failure to try again, not an empty bubble.
    assert_eq!(status, StatusCode::BAD_GATEWAY);
    let (_, system, _) = ask(&owner, "what is this?", "/title/thetvdb-77~2e5").await;
    assert!(
        system.contains("The title on screen: Pilot (id 12"),
        "{system}"
    );
    let (_, system, _) = ask(&kid, "what is this?", "/title/tmdb-949").await;
    assert!(!system.contains("Heat"), "{system}");

    // The household's uids are given, and their tastes hold only what the asker may see.
    let profiles =
        json(call(&app, Method::GET, "/api/v1/me/profiles", Some(&owner), None).await).await;
    let uid = profiles[0]["uid"].as_str().unwrap();
    assert!(system.contains(uid), "{system}");
    let tastes = format!(r#"run tastes {{"uids":["{uid}"]}}"#);
    let (status, _, parents) = ask(&owner, &tastes, "/").await;
    assert_eq!(status, StatusCode::OK);
    assert!(
        parents.contains("Heat") && parents.contains("Up"),
        "{parents}"
    );
    let (_, _, kids) = ask(&kid, &tastes, "/").await;
    assert!(!kids.contains("Heat") && kids.contains("Up"), "{kids}");

    // A long activity log doesn't push out what failed; people who aren't admins get neither.
    let (_, _, problems) = ask(&owner, "run server_problems {}", "/").await;
    assert!(
        problems.contains("the disk is full") && problems.contains("Jobs: {"),
        "{problems}"
    );
    let (_, _, refused) = ask(&kid, "run server_problems {}", "/").await;
    assert_eq!(refused, "error: unknown tool server_problems");
    // Arguments that aren't an object are told to the model, not a crash.
    let (status, _, wrong) = ask(&owner, "run find_titles [1]", "/").await;
    assert_eq!(
        (status, wrong.as_str()),
        (StatusCode::OK, "error: the arguments must be a JSON object")
    );
}

#[tokio::test]
async fn translated_subtitles_keep_every_cue_and_its_timing() {
    use lithium_server::subtitles::translate::{parse, translate};
    let calls = Arc::new(AtomicUsize::new(0));
    let base = stub(calls.clone()).await;
    let model = lithium_server::ai::Model {
        kind: lithium_server::ai::AiKind::OpenaiCompatible,
        endpoint: format!("{base}/v1"),
        model: "m".into(),
        key: None,
    };
    // 70 cues: two batches (60 and 10).
    let vtt: String = (0..70)
        .map(|i| {
            format!(
                "\n00:00:{:02}.000 --> 00:00:{:02}.500\nline {i}\n",
                i % 60,
                i % 60
            )
        })
        .collect();
    let cues = parse(&format!("WEBVTT\n{vtt}"));
    assert_eq!(cues.len(), 70);
    let mut progress = Vec::new();
    let out = translate(&reqwest::Client::new(), &model, &cues, "fre", |n, _| {
        progress.push(n)
    })
    .await
    .unwrap();
    assert_eq!(out.len(), 70);
    assert!(out.iter().zip(&cues).all(|(a, b)| a.timing == b.timing));
    assert_eq!(out[69].text, "LINE 69");
    // The short first answer was asked again: three calls for two batches.
    assert_eq!(calls.load(Ordering::SeqCst), 3);
    assert_eq!(progress.last(), Some(&70));
}

#[tokio::test]
async fn an_admin_decides_who_may_use_the_servers_models() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (sam_id, sam) = create_user(&app, &owner, "sam", "user").await;
    let model = json!({ "name": "House", "kind": "ollama", "model": "m", "for_everyone": true });
    let created = call(
        &app,
        Method::POST,
        "/api/v1/models",
        Some(&owner),
        Some(model),
    )
    .await;
    let model_id = json(created).await["id"].as_i64().unwrap();
    let settings = json!({ "enabled": true, "default_model": model_id });
    call(
        &app,
        Method::PUT,
        "/api/v1/assistant/settings",
        Some(&owner),
        Some(settings),
    )
    .await;
    let mine = |token: String| {
        let app = app.clone();
        async move {
            json(
                call(
                    &app,
                    Method::GET,
                    "/api/v1/me/assistant",
                    Some(&token),
                    None,
                )
                .await,
            )
            .await
        }
    };

    // A local account may use them by default.
    let sams = mine(sam.clone()).await;
    assert_eq!(
        (sams["server_models"].clone(), sams["effective"].clone()),
        (json!(true), json!(model_id))
    );

    // Turned off: no server model is listed, chosen or used; the assistant waits for one of their own.
    let off = call(
        &app,
        Method::PATCH,
        &format!("/api/v1/users/{sam_id}"),
        Some(&owner),
        Some(json!({ "server_ai": false })),
    )
    .await;
    assert_eq!(off.status(), StatusCode::OK);
    assert_eq!(json(off).await["server_ai"], false);
    let sams = mine(sam.clone()).await;
    assert_eq!(sams["server_models"], false);
    assert_eq!(sams["models"], json!([]));
    assert_eq!(sams["available"], false);
    let chosen = call(
        &app,
        Method::PATCH,
        "/api/v1/me/assistant",
        Some(&sam),
        Some(json!({ "model": model_id })),
    )
    .await;
    assert_eq!(chosen.status(), StatusCode::BAD_REQUEST);
    let asked = call(
        &app,
        Method::POST,
        "/api/v1/assistant",
        Some(&sam),
        Some(json!({ "messages": [{ "role": "user", "text": "hi" }], "context": { "page": "/" } })),
    )
    .await;
    assert_eq!(asked.status(), StatusCode::BAD_REQUEST);

    // Their own model still answers them.
    let own = json!({ "name": "Mine", "kind": "openai_compatible", "endpoint": "https://203.0.113.5/v1", "model": "m" });
    call(
        &app,
        Method::POST,
        "/api/v1/me/models",
        Some(&sam),
        Some(own),
    )
    .await;
    assert_eq!(mine(sam).await["available"], true);

    // Admins keep them whatever the setting says.
    assert_eq!(mine(owner).await["effective"], model_id);
}

/// A stand-in model for an admin's assistant: the first message says what to do
/// ("pause download 1", "delete download 1", "make a token"); it makes that one API call with
/// `api_call`, then answers with the tool's result as its reply. Without `api_call`: "no tools".
async fn acting_stub() -> String {
    let app = Router::new().route(
        "/v1/chat/completions",
        post(move |axum::Json(body): axum::Json<Value>| async move {
            let messages = body["messages"].as_array().unwrap();
            let tools: Vec<&str> = body["tools"]
                .as_array()
                .unwrap()
                .iter()
                .filter_map(|t| t["function"]["name"].as_str())
                .collect();
            let first = messages[1]["content"].as_str().unwrap_or_default().to_owned();
            let last = messages.last().unwrap();
            let reply = |args: Value| {
                axum::Json(json!({ "choices": [{ "finish_reason": "tool_calls", "message": { "content": null,
                    "tool_calls": [{ "id": format!("c{}", messages.len()), "type": "function",
                        "function": { "name": args["tool"], "arguments": args["args"].to_string() } }] } }] }))
            };
            if !tools.contains(&"api_call") {
                return reply(json!({ "tool": "answer", "args": { "reply": "no tools" } }));
            }
            if last["role"] != "user" {
                let said = last["content"].as_str().unwrap_or_default();
                return reply(json!({ "tool": "answer", "args": { "reply": said } }));
            }
            let words: Vec<&str> = first.split_whitespace().collect();
            let args = match words.as_slice() {
                ["pause", "download", id] => {
                    json!({ "method": "POST", "path": format!("/downloads/{id}/pause") })
                }
                ["delete", "download", id] => {
                    json!({ "method": "DELETE", "path": format!("/downloads/{id}"), "summary": "Delete Dune" })
                }
                _ => json!({ "method": "POST", "path": "/me/tokens", "body": { "name": "mine", "scope": "full" } }),
            };
            reply(json!({ "tool": "api_call", "args": args }))
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(axum::serve(listener, app).into_future());
    base
}

#[tokio::test]
async fn an_admins_assistant_runs_the_server_and_waits_for_apply() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (_, sam) = create_user(&app, &owner, "sam", "user").await;
    let base = acting_stub().await;
    let model = json!({ "name": "Local", "kind": "openai_compatible", "endpoint": format!("{base}/v1"), "model": "m" });
    let created = call(
        &app,
        Method::POST,
        "/api/v1/models",
        Some(&owner),
        Some(model),
    )
    .await;
    let model_id = json(created).await["id"].as_i64().unwrap();
    let settings = |groups: Value| json!({ "enabled": true, "default_model": model_id, "admin_groups": groups });
    // Every group, by default.
    let put = call(
        &app,
        Method::PUT,
        "/api/v1/assistant/settings",
        Some(&owner),
        Some(json!({ "enabled": true, "default_model": model_id })),
    )
    .await;
    assert_eq!(json(put).await["admin_groups"].as_array().unwrap().len(), 8);
    sql(
        &state,
        "INSERT INTO downloads (id, info_hash, name, source, state, added_at) VALUES
           (1, 'aa', 'Dune', 'magnet:', 'downloading', 'x'), (2, 'bb', 'Heat', 'magnet:', 'downloading', 'x')",
    )
    .await;
    let state_of = |id: i64| {
        let db = state.db.clone();
        async move {
            sqlx::query_scalar::<_, String>("SELECT state FROM downloads WHERE id = ?")
                .bind(id)
                .fetch_optional(&db)
                .await
                .unwrap()
        }
    };
    let ask = |token: String, text: &str| {
        let app = app.clone();
        let body = json!({ "messages": [{ "role": "user", "text": text }] });
        async move {
            json(
                call(
                    &app,
                    Method::POST,
                    "/api/v1/assistant",
                    Some(&token),
                    Some(body),
                )
                .await,
            )
            .await
        }
    };

    // A pause runs at once, as the admin.
    let paused = ask(owner.clone(), "pause download 1").await;
    assert!(paused["actions"].as_array().unwrap().is_empty(), "{paused}");
    assert_eq!(state_of(1).await.as_deref(), Some("paused"));

    // A delete waits for Apply: a card with the exact call, and nothing deleted yet.
    let delete = ask(owner.clone(), "delete download 1").await;
    let card = &delete["actions"][0];
    assert_eq!(
        (
            card["kind"].as_str(),
            card["method"].as_str(),
            card["path"].as_str(),
            card["label"].as_str()
        ),
        (
            Some("apply"),
            Some("DELETE"),
            Some("/downloads/1"),
            Some("Delete Dune")
        ),
        "{delete}"
    );
    assert!(delete["reply"].as_str().unwrap().contains("Apply"));
    assert_eq!(state_of(1).await.as_deref(), Some("paused"));
    let apply = |token: &str, method: &str, path: &str| {
        let app = app.clone();
        let token = token.to_owned();
        let body = json!({ "method": method, "path": path });
        async move {
            call(
                &app,
                Method::POST,
                "/api/v1/assistant/apply",
                Some(&token),
                Some(body),
            )
            .await
            .status()
        }
    };
    // Someone who isn't an admin can't apply it.
    assert_eq!(
        apply(&sam, "DELETE", "/downloads/1").await,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        apply(&owner, "DELETE", "/downloads/1").await,
        StatusCode::OK
    );
    assert_eq!(state_of(1).await, None);

    // Tokens are never made, through the tools or through Apply.
    let token = ask(owner.clone(), "make a token").await;
    assert!(
        token["reply"].as_str().unwrap().contains("never"),
        "{token}"
    );
    assert_eq!(
        apply(&owner, "POST", "/me/tokens").await,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        apply(&owner, "POST", "/assistant/apply").await,
        StatusCode::FORBIDDEN
    );

    // Downloads turned off: refused, said, and Apply refuses it too.
    let groups: Vec<&str> = vec![
        "requests",
        "wanted",
        "upkeep",
        "download_settings",
        "indexers_subtitles",
        "users",
        "libraries_server",
    ];
    let off = call(
        &app,
        Method::PUT,
        "/api/v1/assistant/settings",
        Some(&owner),
        Some(settings(json!(groups))),
    )
    .await;
    assert_eq!(off.status(), StatusCode::OK);
    let got = json(
        call(
            &app,
            Method::GET,
            "/api/v1/assistant/settings",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(got["admin_groups"], json!(groups));
    let refused = ask(owner.clone(), "pause download 2").await;
    assert!(
        refused["reply"].as_str().unwrap().contains("turned off"),
        "{refused}"
    );
    assert_eq!(state_of(2).await.as_deref(), Some("downloading"));
    assert_eq!(
        apply(&owner, "POST", "/downloads/2/pause").await,
        StatusCode::FORBIDDEN
    );

    // Someone who isn't an admin gets no server tools.
    let sams = ask(sam.clone(), "pause download 2").await;
    assert_eq!(sams["reply"], "no tools");

    // A read-only token can't change anything through its assistant.
    call(
        &app,
        Method::PUT,
        "/api/v1/assistant/settings",
        Some(&owner),
        Some(settings(json!(["downloads"]))),
    )
    .await;
    let made = call(
        &app,
        Method::POST,
        "/api/v1/me/tokens",
        Some(&owner),
        Some(json!({ "name": "reader", "scope": "read" })),
    )
    .await;
    let reader = json(made).await["secret"].as_str().unwrap().to_owned();
    let read_only = ask(reader, "pause download 2").await;
    assert!(
        read_only["reply"].as_str().unwrap().contains("scope"),
        "{read_only}"
    );
    assert_eq!(state_of(2).await.as_deref(), Some("downloading"));
}
