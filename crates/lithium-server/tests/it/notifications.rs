use crate::common;

use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::Router;
use axum::http::{HeaderMap, Method, StatusCode, Uri};
use common::{call, create_library, create_user, json, setup_owner};
use lithium_server::notify::whatsapp::WhatsApp;
use lithium_server::notify::{self, Audience, Notice, Notifier};
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};

/// What the stand-in services received: (path, ntfy title header, body).
type Received = Arc<Mutex<Vec<(String, Option<String>, String)>>>;

/// A local stand-in for Telegram, Discord, Slack, ntfy and webhooks: it keeps every request,
/// and refuses Telegram's bot `bad`.
async fn receiver() -> (String, Received) {
    let got: Received = Arc::default();
    let kept = got.clone();
    let app = axum::Router::new().fallback(
        move |uri: Uri, headers: HeaderMap, body: axum::body::Bytes| {
            // Photos come as multipart with JPEG bytes: kept as lossy text.
            let body = String::from_utf8_lossy(&body).into_owned();
            let kept = kept.clone();
            async move {
                let title = headers
                    .get("title")
                    .and_then(|v| v.to_str().ok())
                    .map(str::to_owned);
                kept.lock()
                    .unwrap()
                    .push((uri.path().to_owned(), title, body));
                if uri.path() == "/latest.json" {
                    return (StatusCode::OK, r#"{"version":"v99.0.0"}"#);
                }
                if uri.path().starts_with("/botbad/") {
                    return (
                        StatusCode::UNAUTHORIZED,
                        r#"{"ok":false,"description":"Unauthorized"}"#,
                    );
                }
                (StatusCode::OK, r#"{"ok":true}"#)
            }
        },
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(axum::serve(listener, app).into_future());
    (url, got)
}

async fn setup() -> (
    AppState,
    Router,
    String,
    String,
    Received,
    tempfile::TempDir,
) {
    let (mut state, data) = common::state().await;
    let (url, got) = receiver().await;
    state.notify = Arc::new(Notifier {
        telegram_api: url.clone(),
        ntfy_server: url.clone(),
        update_feed: format!("{url}/latest.json"),
        retry_after: Duration::ZERO,
        local_ok: true,
        quiet: Duration::ZERO,
        ..Notifier::default()
    });
    state.whatsapp = WhatsApp::fake(data.path(), state.events.clone());
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    (state, app, owner, url, got, data)
}

async fn send(
    app: &Router,
    method: Method,
    uri: &str,
    token: &str,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let response = call(app, method, uri, Some(token), body).await;
    let status = response.status();
    let body = if status == StatusCode::NO_CONTENT {
        Value::Null
    } else {
        json(response).await
    };
    (status, body)
}

async fn channel(app: &Router, token: &str, body: Value) -> i64 {
    let (status, created) = send(app, Method::POST, "/api/v1/me/channels", token, Some(body)).await;
    assert_eq!(status, StatusCode::CREATED, "{created}");
    created["id"].as_i64().unwrap()
}

/// Waits until the stand-in got `n` requests.
async fn received(got: &Received, n: usize) -> Vec<(String, Option<String>, String)> {
    // Up to 10 s: a busy CI runner can take seconds to deliver.
    for _ in 0..500 {
        if got.lock().unwrap().len() >= n {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    got.lock().unwrap().clone()
}

#[tokio::test]
async fn switches_default_save_and_refuse_unknown_keys() {
    let (_state, app, owner, _url, _got, _data) = setup().await;
    let (status, settings) =
        send(&app, Method::GET, "/api/v1/me/notifications", &owner, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(settings["on"], true);
    let enabled = |s: &Value, key: &str| {
        s["kinds"]
            .as_array()
            .unwrap()
            .iter()
            .find(|k| k["key"] == key)
            .map(|k| k["enabled"].clone())
    };
    assert_eq!(enabled(&settings, "request.available"), Some(json!(true)));
    assert_eq!(enabled(&settings, "library.new"), Some(json!(true)));
    assert_eq!(enabled(&settings, "download.failed"), Some(json!(true)));
    assert_eq!(settings["email_ready"], false);

    let body = json!({ "on": true, "kinds": { "library.new": false, "request.available": false } });
    let (status, saved) = send(
        &app,
        Method::PUT,
        "/api/v1/me/notifications",
        &owner,
        Some(body),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(enabled(&saved, "library.new"), Some(json!(false)));
    assert_eq!(enabled(&saved, "request.available"), Some(json!(false)));

    let (_, user) = create_user(&app, &owner, "lee", "user").await;
    let (_, mine) = send(&app, Method::GET, "/api/v1/me/notifications", &user, None).await;
    assert_eq!(
        enabled(&mine, "download.failed"),
        None,
        "a user doesn't see admin notifications"
    );
    for kinds in [json!({ "nope": true }), json!({ "download.failed": true })] {
        let (status, _) = send(
            &app,
            Method::PUT,
            "/api/v1/me/notifications",
            &user,
            Some(json!({ "on": true, "kinds": kinds })),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
    }
}

#[tokio::test]
async fn channels_are_checked_kept_private_and_tested() {
    let (_state, app, owner, url, got, _data) = setup().await;
    // Checked per kind.
    for bad in [
        json!({ "kind": "pigeon" }),
        json!({ "kind": "telegram", "config": { "chat_id": "42" } }),
        json!({ "kind": "telegram", "secret": "t", "config": { "chat_id": "not a chat" } }),
        json!({ "kind": "discord", "secret": "ftp://example.com/hook" }),
        json!({ "kind": "ntfy", "config": { "topic": "with spaces" } }),
        json!({ "kind": "email", "config": { "address": "alex@example.com" } }),
        json!({ "kind": "webhook", "secret": format!("{url}/hook"), "overrides": { "nope": true } }),
    ] {
        let (status, _) = send(
            &app,
            Method::POST,
            "/api/v1/me/channels",
            &owner,
            Some(bad.clone()),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{bad}");
    }

    let telegram = channel(
        &app,
        &owner,
        json!({ "kind": "telegram", "secret": "good", "config": { "chat_id": "-100123" } }),
    )
    .await;
    let discord = channel(
        &app,
        &owner,
        json!({ "kind": "discord", "secret": format!("{url}/discord") }),
    )
    .await;
    let slack = channel(
        &app,
        &owner,
        json!({ "kind": "slack", "secret": format!("{url}/slack") }),
    )
    .await;
    let webhook = channel(
        &app,
        &owner,
        json!({ "kind": "webhook", "name": "Home Assistant", "secret": format!("{url}/hook") }),
    )
    .await;
    let ntfy = channel(
        &app,
        &owner,
        json!({ "kind": "ntfy", "config": { "topic": "lithium-alex" } }),
    )
    .await;

    // The token and the webhook addresses never come back.
    let (_, list) = send(&app, Method::GET, "/api/v1/me/channels", &owner, None).await;
    let text = list.to_string();
    assert!(
        !text.contains("good") && !text.contains("/discord") && !text.contains("/hook"),
        "{text}"
    );
    assert_eq!(list[0]["secret_set"], true);
    assert_eq!(list[0]["config"]["chat_id"], "-100123");
    assert_eq!(list[3]["name"], "Home Assistant");

    for id in [telegram, discord, slack, webhook, ntfy] {
        let (status, result) = send(
            &app,
            Method::POST,
            &format!("/api/v1/me/channels/{id}/test"),
            &owner,
            None,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(result["ok"], true, "{result}");
    }
    let got = received(&got, 5).await;
    let at = |path: &str| {
        got.iter()
            .find(|(p, _, _)| p == path)
            .unwrap_or_else(|| panic!("nothing at {path}: {got:?}"))
            .clone()
    };
    // A test carries Lithium's logo on a poster: a photo, the text as its caption.
    let photo = at("/botgood/sendPhoto").2;
    assert!(photo.contains("-100123"), "{photo}");
    assert!(photo.contains("🔔 Test from Lithium"));
    assert!(photo.contains("Content-Type: image/jpeg"));
    let upload = at("/discord").2;
    assert!(upload.contains("name=\"files[0]\""));
    assert!(upload.contains("Test from Lithium"));
    let slack_body: Value = serde_json::from_str(&at("/slack").2).unwrap();
    assert!(slack_body["text"].is_string());
    let hook: Value = serde_json::from_str(&at("/hook").2).unwrap();
    assert_eq!(hook["key"], "test");
    assert_eq!(hook["title"], "Test from Lithium");
    let ntfy_request = at("/lithium-alex");
    // "🔔 Test from Lithium", as an RFC 2047 encoded word.
    assert_eq!(
        ntfy_request.1.as_deref(),
        Some("=?UTF-8?B?8J+UlCBUZXN0IGZyb20gTGl0aGl1bQ==?=")
    );

    // A wrong token: the error is said and kept on the channel; a blank secret keeps the saved one.
    let path = format!("/api/v1/me/channels/{telegram}");
    let (status, _) = send(
        &app,
        Method::PATCH,
        &path,
        &owner,
        Some(json!({ "secret": "bad" })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (_, result) = send(&app, Method::POST, &format!("{path}/test"), &owner, None).await;
    assert_eq!(result["ok"], false);
    assert!(
        result["error"].as_str().unwrap().contains("Unauthorized"),
        "{result}"
    );
    let (_, changed) = send(
        &app,
        Method::PATCH,
        &path,
        &owner,
        Some(json!({ "secret": "", "name": "Phone" })),
    )
    .await;
    assert_eq!(changed["name"], "Phone");
    assert_eq!(changed["secret_set"], true);
    assert!(
        changed["last_error"]
            .as_str()
            .unwrap()
            .contains("Unauthorized")
    );

    // Someone else's channel is out of reach.
    let (_, lee) = create_user(&app, &owner, "lee", "user").await;
    let (status, _) = send(
        &app,
        Method::PATCH,
        &path,
        &lee,
        Some(json!({ "enabled": false })),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = send(&app, Method::POST, &format!("{path}/test"), &lee, None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = send(&app, Method::DELETE, &path, &owner, None).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn this_device_goes_with_its_session() {
    let (state, app, owner, _url, _got, _data) = setup().await;
    let (_, lee) = create_user(&app, &owner, "lee", "user").await;
    let id = channel(&app, &lee, json!({ "kind": "device" })).await;
    let (_, list) = send(&app, Method::GET, "/api/v1/me/channels", &lee, None).await;
    assert_eq!(list[0]["this_device"], true);
    assert_eq!(list[0]["name"], "This device");
    let (status, _) = send(&app, Method::POST, "/api/v1/auth/logout", &lee, None).await;
    assert!(status.is_success());
    let left: i64 = sqlx::query_scalar("SELECT count(*) FROM notification_channels WHERE id = ?")
        .bind(id)
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(left, 0);
}

#[tokio::test]
async fn a_notice_reaches_who_may_see_it_as_they_chose() {
    let (state, app, owner, url, got, _data) = setup().await;
    let movies = tempfile::tempdir().unwrap();
    let library = create_library(&app, &owner, "movies", movies.path()).await["id"]
        .as_i64()
        .unwrap();
    let (lee_id, lee) = create_user(&app, &owner, "lee", "user").await;
    let owner_id: i64 = sqlx::query_scalar("SELECT id FROM users WHERE role = 'owner'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    channel(
        &app,
        &owner,
        json!({ "kind": "webhook", "secret": format!("{url}/owner") }),
    )
    .await;
    let lees = channel(
        &app,
        &lee,
        json!({ "kind": "webhook", "secret": format!("{url}/lee") }),
    )
    .await;
    let notice = |key: &'static str, audience: Audience, library: Option<i64>| Notice {
        key,
        audience,
        title: key.into(),
        body: String::new(),
        link: None,
        item: None,
        library,
        emoji: "",
        pictures: Vec::new(),
        image: None,
        listing: None,
    };
    let paths = |got: &[(String, Option<String>, String)]| {
        got.iter()
            .map(|(p, _, b)| {
                format!(
                    "{p} {}",
                    serde_json::from_str::<Value>(b).unwrap()["key"]
                        .as_str()
                        .unwrap()
                )
            })
            .collect::<Vec<_>>()
    };

    // Lee can't see the library: only the owner hears of it (on, as both turned it on).
    for token in [&owner, &lee] {
        let body = json!({ "on": true, "kinds": { "library.new": true } });
        send(
            &app,
            Method::PUT,
            "/api/v1/me/notifications",
            token,
            Some(body),
        )
        .await;
    }
    notify::send(
        &state,
        notice("library.new", Audience::Everyone, Some(library)),
    )
    .await;
    // Admin notifications never reach Lee.
    notify::send(
        &state,
        notice(
            "download.failed",
            Audience::Users(vec![owner_id, lee_id]),
            None,
        ),
    )
    .await;
    // Lee's channel turns "request.available" off; the owner's main switch is off.
    let path = format!("/api/v1/me/channels/{lees}");
    send(
        &app,
        Method::PATCH,
        &path,
        &lee,
        Some(json!({ "overrides": { "request.available": false } })),
    )
    .await;
    send(
        &app,
        Method::PUT,
        "/api/v1/me/notifications",
        &owner,
        Some(json!({ "on": false })),
    )
    .await;
    notify::send(
        &state,
        notice(
            "request.available",
            Audience::Users(vec![owner_id, lee_id]),
            None,
        ),
    )
    .await;
    // Lee's channel turns "request.decided" on, over nothing: it's on by default anyway.
    notify::send(
        &state,
        notice("request.decided", Audience::Users(vec![lee_id]), None),
    )
    .await;

    let got = received(&got, 3).await;
    tokio::time::sleep(Duration::from_millis(100)).await;
    let mut seen = paths(&got);
    seen.sort();
    assert_eq!(
        seen,
        [
            "/lee request.decided",
            "/owner download.failed",
            "/owner library.new"
        ]
    );
}

#[tokio::test]
async fn the_servers_email_is_for_admins_and_keeps_its_password() {
    let (_state, app, owner, _url, _got, _data) = setup().await;
    let (_, lee) = create_user(&app, &owner, "lee", "user").await;
    let smtp = json!({ "host": "mail.example.com", "port": 587, "security": "", "user": "lithium", "from": "Lithium <lithium@example.com>" });
    let (status, _) = send(
        &app,
        Method::PUT,
        "/api/v1/server/email",
        &lee,
        Some(json!({ "smtp": smtp.clone(), "password": "p" })),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    for bad in [
        json!({ "host": "bad host", "port": 587, "security": "starttls", "from": "lithium@example.com" }),
        json!({ "host": "mail.example.com", "port": 587, "security": "ssl3", "from": "lithium@example.com" }),
        json!({ "host": "mail.example.com", "port": 587, "security": "tls", "from": "nobody" }),
    ] {
        let (status, _) = send(
            &app,
            Method::PUT,
            "/api/v1/server/email",
            &owner,
            Some(json!({ "smtp": bad })),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
    }
    let (status, saved) = send(
        &app,
        Method::PUT,
        "/api/v1/server/email",
        &owner,
        Some(json!({ "smtp": smtp.clone(), "password": "s3cret" })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    assert_eq!(saved["password_set"], true);
    assert_eq!(saved["smtp"]["security"], "starttls");
    assert!(!saved.to_string().contains("s3cret"));
    let (_, kept) = send(
        &app,
        Method::PUT,
        "/api/v1/server/email",
        &owner,
        Some(json!({ "smtp": smtp })),
    )
    .await;
    assert_eq!(kept["password_set"], true);
    // Now an Email channel can be added.
    let (_, settings) = send(&app, Method::GET, "/api/v1/me/notifications", &lee, None).await;
    assert_eq!(settings["email_ready"], true);
    channel(
        &app,
        &lee,
        json!({ "kind": "email", "config": { "address": "lee@example.com" } }),
    )
    .await;
}

/// Adds an item as a scan would; answers its id.
async fn item(
    state: &AppState,
    library: i64,
    parent: Option<i64>,
    kind: &str,
    title: &str,
    ids: Value,
) -> i64 {
    // A new library's first scan removes titles without files, like these.
    state.scanner.wait_idle(library).await;
    sqlx::query_scalar(
        "INSERT INTO items (library_id, parent_id, kind, title, sort_title, match_key, external_ids, metadata_status, added_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'matched', '2026-01-01T00:00:00Z') RETURNING id",
    )
    .bind(library)
    .bind(parent)
    .bind(kind)
    .bind(title)
    .bind(title)
    .bind(format!("{kind}:{title}"))
    .bind(ids.to_string())
    .fetch_one(&state.db)
    .await
    .unwrap()
}

/// The stand-in's requests as "path key title", sorted, once `n` arrived.
async fn told(got: &Received, n: usize) -> Vec<String> {
    let got = received(got, n).await;
    tokio::time::sleep(Duration::from_millis(100)).await;
    let mut seen: Vec<String> = got
        .iter()
        .filter(|(p, ..)| p != "/latest.json")
        .map(|(p, _, b)| {
            let b: Value = serde_json::from_str(b).unwrap();
            format!(
                "{p} {} {}",
                b["key"].as_str().unwrap(),
                b["title"].as_str().unwrap()
            )
        })
        .collect();
    seen.sort();
    seen
}

/// The owner and Lee each with a webhook, Lee seeing `library`, both with every notification on.
async fn two_people(state: &AppState, app: &Router, owner: &str, url: &str, library: i64) -> i64 {
    let (lee_id, lee) = create_user(app, owner, "lee", "user").await;
    sqlx::query("INSERT INTO library_access (library_id, user_id) VALUES (?, ?)")
        .bind(library)
        .bind(lee_id)
        .execute(&state.db)
        .await
        .unwrap();
    for (token, path, admin) in [(owner, "owner", true), (lee.as_str(), "lee", false)] {
        channel(
            app,
            token,
            json!({ "kind": "webhook", "secret": format!("{url}/{path}") }),
        )
        .await;
        let every: serde_json::Map<String, Value> = notify::CATALOG
            .iter()
            .filter(|k| admin || !k.admin)
            .map(|k| (k.key.to_string(), json!(true)))
            .collect();
        let (status, _) = send(
            app,
            Method::PUT,
            "/api/v1/me/notifications",
            token,
            Some(json!({ "on": true, "kinds": every })),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
    }
    lee_id
}

#[tokio::test]
async fn requests_tell_who_asked_and_admins() {
    let (state, app, owner, url, got, _data) = setup().await;
    let movies = tempfile::tempdir().unwrap();
    let library = create_library(&app, &owner, "movies", movies.path()).await["id"]
        .as_i64()
        .unwrap();
    let lee = two_people(&state, &app, &owner, &url, library).await;
    let request: i64 = sqlx::query_scalar(
        "INSERT INTO requests (user_id, kind, provider, provider_id, title, created_at)
         VALUES (?, 'movie', 'tmdb', '603', 'The Matrix', '2026-01-01T00:00:00Z') RETURNING id",
    )
    .bind(lee)
    .fetch_one(&state.db)
    .await
    .unwrap();
    notify::sources::request_new(&state, request).await;
    sqlx::query("UPDATE requests SET status = 'accepted' WHERE id = ?")
        .bind(request)
        .execute(&state.db)
        .await
        .unwrap();
    notify::sources::request_decided(&state, request).await;
    // Nothing yet: the title isn't here.
    notify::sources::on_event(
        &state,
        &json!({ "type": "metadata.updated", "data": { "library_id": library } }),
    )
    .await;
    item(
        &state,
        library,
        None,
        "movie",
        "The Matrix",
        json!({ "tmdb": "603" }),
    )
    .await;
    for _ in 0..2 {
        // Told once, however many events follow.
        notify::sources::on_event(
            &state,
            &json!({ "type": "metadata.updated", "data": { "library_id": library } }),
        )
        .await;
    }
    assert_eq!(
        told(&got, 3).await,
        [
            "/lee request.available Request available",
            "/lee request.decided Request accepted",
            "/owner request.new New request",
        ]
    );
}

/// A download for a wanted movie (`season` None), else for episodes of a wanted show.
async fn wanted_download(
    state: &AppState,
    library: i64,
    title: &str,
    season: Option<(i64, &str)>,
) -> i64 {
    let kind = if season.is_some() { "show" } else { "movie" };
    let wanted: i64 = sqlx::query_scalar(
        "INSERT INTO wanted (library_id, kind, provider, provider_id, title, added_at)
         VALUES (?, ?, 'tmdb', ?, ?, '2026-01-01T00:00:00Z')
         ON CONFLICT (kind, provider, provider_id) DO UPDATE SET title = excluded.title RETURNING id",
    )
    .bind(library)
    .bind(kind)
    .bind(title)
    .bind(title)
    .fetch_one(&state.db)
    .await
    .unwrap();
    sqlx::query_scalar(
        "INSERT INTO downloads (info_hash, name, source, added_at, wanted_id, season, episodes)
         VALUES (hex(randomblob(20)), ?, 'magnet:?xt=urn:btih:x', '2026-01-01T00:00:00Z', ?, ?, ?) RETURNING id",
    )
    .bind(format!("{title}.mkv"))
    .bind(wanted)
    .bind(season.map(|(s, _)| s))
    .bind(season.map(|(_, e)| e))
    .fetch_one(&state.db)
    .await
    .unwrap()
}

#[tokio::test]
async fn scans_and_downloads_tell_who_they_concern() {
    let (state, app, owner, url, got, _data) = setup().await;
    let folder = tempfile::tempdir().unwrap();
    let shows = create_library(&app, &owner, "shows", folder.path()).await["id"]
        .as_i64()
        .unwrap();
    let hidden = create_library(&app, &owner, "movies", tempfile::tempdir().unwrap().path()).await
        ["id"]
        .as_i64()
        .unwrap();
    let lee = two_people(&state, &app, &owner, &url, shows).await;
    let show = item(&state, shows, None, "show", "Severance", json!({})).await;
    let season = item(&state, shows, Some(show), "season", "Season 1", json!({})).await;
    let first = item(
        &state,
        shows,
        Some(season),
        "episode",
        "Good News About Hell",
        json!({}),
    )
    .await;
    // Lee watched episode 1 last week; nobody watched the other show.
    sqlx::query(
        "INSERT INTO plays (user_id, item_id, started_at, updated_at, last_position, duration)
         VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-7 days'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), 10, 3000)",
    )
    .bind(lee)
    .bind(first)
    .execute(&state.db)
    .await
    .unwrap();
    let after = first;
    item(
        &state,
        shows,
        Some(season),
        "episode",
        "Half Loop",
        json!({}),
    )
    .await;
    item(
        &state,
        shows,
        Some(season),
        "episode",
        "In Perpetuity",
        json!({}),
    )
    .await;
    let other = item(&state, shows, None, "show", "Andor", json!({})).await;
    item(&state, shows, Some(other), "episode", "Kassa", json!({})).await;
    notify::sources::on_event(
        &state,
        &json!({ "type": "library.scan", "data": { "library_id": shows, "state": "finished", "added": 4, "after_item": after } }),
    )
    .await;
    // A library Lee can't see, then admin news.
    let secret = item(&state, hidden, None, "movie", "Hidden", json!({})).await;
    notify::sources::on_event(
        &state,
        &json!({ "type": "library.scan", "data": { "library_id": hidden, "state": "finished", "added": 1, "after_item": secret - 1 } }),
    )
    .await;
    notify::sources::on_event(
        &state,
        &json!({ "type": "library.scan", "data": { "library_id": hidden, "state": "failed", "error": "folder gone" } }),
    )
    .await;
    let download = wanted_download(&state, shows, "Dune", None).await;
    // The import records what it brought, then says it's done.
    notify::sources::downloaded(&state, download).await.unwrap();
    for (kind, error) in [
        ("download.imported", Value::Null),
        ("download.stalled", Value::Null),
    ] {
        notify::sources::on_event(
            &state,
            &json!({ "type": kind, "data": { "id": download, "error": error } }),
        )
        .await;
    }
    assert_eq!(
        told(&got, 8).await,
        [
            "/lee episode.new 2 new Severance episodes",
            "/lee library.new 1 new show",
            "/owner download.done Downloaded",
            "/owner download.failed Download stuck: no peers",
            "/owner library.new 1 new movie",
            "/owner library.new 1 new show",
            "/owner server.problem A scan failed",
        ]
    );
}

#[tokio::test]
async fn a_playlist_shared_and_a_new_version_are_told() {
    let (state, app, owner, url, got, _data) = setup().await;
    let movies = tempfile::tempdir().unwrap();
    let library = create_library(&app, &owner, "movies", movies.path()).await["id"]
        .as_i64()
        .unwrap();
    let lee = two_people(&state, &app, &owner, &url, library).await;
    let (status, playlist) = send(
        &app,
        Method::POST,
        "/api/v1/playlists",
        &owner,
        Some(json!({ "name": "Friday" })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{playlist}");
    let path = format!("/api/v1/playlists/{}/members", playlist["id"]);
    for role in ["view", "edit"] {
        // A change of role isn't a new share.
        let (status, _) = send(
            &app,
            Method::PUT,
            &path,
            &owner,
            Some(json!({ "user_id": lee, "role": role })),
        )
        .await;
        assert_eq!(status, StatusCode::NO_CONTENT);
    }
    // A newer version: told once to admins, however often the check runs.
    notify::sources::daily(&state).await;
    notify::sources::daily(&state).await;
    // This machine's own disk may be nearly full: that notice isn't what's checked here.
    let mut seen = told(&got, 4).await;
    seen.retain(|s| !s.ends_with("Storage almost full"));
    assert_eq!(
        seen,
        [
            "/lee shared.with_you Shared with you",
            "/owner update.available Update available"
        ]
    );
}

async fn server_channel(app: &Router, token: &str, body: Value) -> Value {
    let (status, created) = send(
        app,
        Method::POST,
        "/api/v1/server/channels",
        token,
        Some(body),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{created}");
    created
}

#[tokio::test]
async fn server_channels_are_for_admins_and_keep_their_secret() {
    let (_state, app, owner, url, got, _data) = setup().await;
    let (_, lee) = create_user(&app, &owner, "lee", "user").await;
    for (method, uri) in [
        (Method::GET, "/api/v1/server/channels"),
        (Method::POST, "/api/v1/server/channels"),
        (Method::PATCH, "/api/v1/server/channels/1"),
        (Method::DELETE, "/api/v1/server/channels/1"),
        (Method::POST, "/api/v1/server/channels/1/test"),
    ] {
        let (status, _) = send(&app, method, uri, &lee, Some(json!({ "kind": "webhook" }))).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{uri}");
    }
    let hook = format!("{url}/server-hook");
    let created = server_channel(
        &app,
        &owner,
        json!({ "kind": "webhook", "name": "Public", "secret": hook }),
    )
    .await;
    // New channels carry the news anyone may see; the secret never comes back.
    assert_eq!(
        created["kinds"],
        json!(["request.available", "episode.new", "library.new"])
    );
    assert_eq!(created["secret_set"], true);
    assert_eq!(created["libraries"], json!([]));
    let (status, listed) = send(&app, Method::GET, "/api/v1/server/channels", &owner, None).await;
    assert_eq!(status, StatusCode::OK);
    assert!(!listed.to_string().contains("server-hook"), "{listed}");
    let keys: Vec<&str> = listed["kinds"]
        .as_array()
        .unwrap()
        .iter()
        .map(|k| k["key"].as_str().unwrap())
        .collect();
    assert!(!keys.contains(&"request.decided") && !keys.contains(&"shared.with_you"));
    assert!(keys.contains(&"download.done"));
    // No "this device", no personal notifications, no unknown library.
    for bad in [
        json!({ "kind": "device" }),
        json!({ "kind": "webhook", "secret": hook, "kinds": ["request.decided"] }),
        json!({ "kind": "webhook", "secret": hook, "libraries": [999] }),
        json!({ "kind": "webhook" }),
    ] {
        let (status, _) = send(
            &app,
            Method::POST,
            "/api/v1/server/channels",
            &owner,
            Some(bad.clone()),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{bad}");
    }
    let id = created["id"].as_i64().unwrap();
    let (status, tested) = send(
        &app,
        Method::POST,
        &format!("/api/v1/server/channels/{id}/test"),
        &owner,
        None,
    )
    .await;
    assert_eq!(
        (status, tested["ok"].as_bool()),
        (StatusCode::OK, Some(true))
    );
    assert_eq!(received(&got, 1).await[0].0, "/server-hook");
    let (status, changed) = send(
        &app,
        Method::PATCH,
        &format!("/api/v1/server/channels/{id}"),
        &owner,
        Some(json!({ "enabled": false, "kinds": ["server.problem"], "secret": "" })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{changed}");
    assert_eq!(
        (
            &changed["enabled"],
            &changed["kinds"],
            &changed["secret_set"]
        ),
        (&json!(false), &json!(["server.problem"]), &json!(true))
    );
    assert!(changed["last_ok_at"].is_string());
    let (status, _) = send(
        &app,
        Method::DELETE,
        &format!("/api/v1/server/channels/{id}"),
        &owner,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn server_channels_carry_what_they_chose_once() {
    let (state, app, owner, url, got, _data) = setup().await;
    let shows =
        create_library(&app, &owner, "shows", tempfile::tempdir().unwrap().path()).await["id"]
            .as_i64()
            .unwrap();
    let movies = create_library(&app, &owner, "movies", tempfile::tempdir().unwrap().path()).await
        ["id"]
        .as_i64()
        .unwrap();
    let lee = two_people(&state, &app, &owner, &url, shows).await;
    server_channel(
        &app,
        &owner,
        json!({ "kind": "webhook", "secret": format!("{url}/server") }),
    )
    .await;
    server_channel(
        &app,
        &owner,
        json!({ "kind": "webhook", "secret": format!("{url}/elsewhere"), "libraries": [movies] }),
    )
    .await;
    server_channel(
        &app,
        &owner,
        json!({ "kind": "webhook", "secret": format!("{url}/admins"), "kinds": ["download.done"] }),
    )
    .await;
    let show = item(&state, shows, None, "show", "Severance", json!({})).await;
    let season = item(&state, shows, Some(show), "season", "Season 1", json!({})).await;
    let first = item(&state, shows, Some(season), "episode", "Pilot", json!({})).await;
    // Both people follow Severance.
    let owner_id: i64 = sqlx::query_scalar("SELECT id FROM users WHERE role = 'owner'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    for user in [owner_id, lee] {
        sqlx::query(
            "INSERT INTO plays (user_id, item_id, started_at, updated_at, last_position, duration)
             VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-7 days'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), 10, 3000)",
        )
        .bind(user)
        .bind(first)
        .execute(&state.db)
        .await
        .unwrap();
    }
    for title in ["Half Loop", "In Perpetuity"] {
        item(&state, shows, Some(season), "episode", title, json!({})).await;
    }
    let other = item(&state, shows, None, "show", "Andor", json!({})).await;
    item(&state, shows, Some(other), "episode", "Kassa", json!({})).await;
    notify::sources::on_event(
        &state,
        &json!({ "type": "library.scan", "data": { "library_id": shows, "state": "finished", "added": 4, "after_item": first } }),
    )
    .await;
    // Lee's request arrives: Lee is told, the server's channels without Lee's name.
    let request: i64 = sqlx::query_scalar(
        "INSERT INTO requests (user_id, kind, provider, provider_id, title, status, created_at)
         VALUES (?, 'movie', 'tmdb', '603', 'The Matrix', 'accepted', '2026-01-01T00:00:00Z') RETURNING id",
    )
    .bind(lee)
    .fetch_one(&state.db)
    .await
    .unwrap();
    notify::sources::request_decided(&state, request).await;
    item(
        &state,
        shows,
        None,
        "movie",
        "The Matrix",
        json!({ "tmdb": "603" }),
    )
    .await;
    notify::sources::on_event(
        &state,
        &json!({ "type": "metadata.updated", "data": { "library_id": shows } }),
    )
    .await;
    let download = wanted_download(&state, shows, "Dune", None).await;
    // The import records what it brought, then says it's done.
    notify::sources::downloaded(&state, download).await.unwrap();
    notify::sources::on_event(
        &state,
        &json!({ "type": "download.imported", "data": { "id": download } }),
    )
    .await;
    assert_eq!(
        told(&got, 11).await,
        [
            "/admins download.done Downloaded",
            "/lee episode.new 2 new Severance episodes",
            "/lee library.new 1 new show",
            "/lee request.available Request available",
            "/lee request.decided Request accepted",
            "/owner download.done Downloaded",
            "/owner episode.new 2 new Severance episodes",
            "/owner library.new 1 new show",
            "/server episode.new 2 new Severance episodes",
            // Andor is new: its episode is part of "1 new show".
            "/server library.new 1 new show",
            "/server request.available Now available",
        ]
    );
    let server: Vec<String> = got
        .lock()
        .unwrap()
        .iter()
        .filter(|(p, ..)| p == "/server")
        .map(|(.., b)| b.to_lowercase())
        .collect();
    assert!(server.iter().all(|b| !b.contains("lee")), "{server:?}");
}

/// Gives `item` a stored poster of one colour, as artwork fetching would.
async fn poster(state: &AppState, item: i64, color: [u8; 3]) {
    let dir = state.metadata.images_dir.join(item.to_string());
    std::fs::create_dir_all(&dir).unwrap();
    image::RgbImage::from_pixel(200, 300, image::Rgb(color))
        .save(dir.join("poster.jpg"))
        .unwrap();
    sqlx::query("UPDATE items SET poster = 'poster.jpg' WHERE id = ?")
        .bind(item)
        .execute(&state.db)
        .await
        .unwrap();
}

#[tokio::test]
async fn new_titles_come_with_their_posters_and_an_emoji() {
    let (state, app, owner, url, got, _data) = setup().await;
    let movies = create_library(&app, &owner, "movies", tempfile::tempdir().unwrap().path()).await
        ["id"]
        .as_i64()
        .unwrap();
    channel(
        &app,
        &owner,
        json!({ "kind": "telegram", "secret": "good", "config": { "chat_id": "42" } }),
    )
    .await;
    channel(
        &app,
        &owner,
        json!({ "kind": "discord", "secret": format!("{url}/discord") }),
    )
    .await;
    channel(
        &app,
        &owner,
        json!({ "kind": "ntfy", "config": { "topic": "films" } }),
    )
    .await;
    let scanned = |after: i64| json!({ "type": "library.scan", "data": { "library_id": movies, "state": "finished", "added": 1, "after_item": after } });

    // Six movies, five with a poster: one preview, the text as caption.
    let mut after = 0;
    for (i, title) in ["Dune", "Arrival", "Heat", "Alien", "Ronin", "Up"]
        .iter()
        .enumerate()
    {
        let id = item(&state, movies, None, "movie", title, json!({})).await;
        if i != 1 {
            poster(&state, id, [40 * i as u8, 90, 200]).await;
        }
        if i == 0 {
            after = id - 1;
        }
    }
    notify::sources::on_event(&state, &scanned(after)).await;
    let first = received(&got, 3).await;
    let at = |got: &[(String, Option<String>, String)], path: &str| {
        got.iter()
            .find(|(p, ..)| p == path)
            .unwrap_or_else(|| panic!("nothing at {path}: {got:?}"))
            .clone()
    };
    let photo = at(&first, "/botgood/sendPhoto").2;
    assert!(photo.contains("name=\"caption\""), "{photo}");
    assert!(photo.contains("🍿 6 new movies\nDune, Arrival, Heat and 3 more"));
    assert!(photo.contains("filename=\"lithium.jpg\""));
    assert!(photo.contains("Content-Type: image/jpeg"));
    let discord = at(&first, "/discord").2;
    assert!(discord.contains("name=\"files[0]\""));
    assert!(discord.contains("🍿 6 new movies"));
    // ntfy: the picture is the body, the title an encoded word.
    let ntfy = at(&first, "/films");
    assert!(ntfy.1.unwrap().starts_with("=?UTF-8?B?"));

    // One movie with no poster: text, still with its emoji.
    got.lock().unwrap().clear();
    let bare = item(&state, movies, None, "movie", "Tenet", json!({})).await;
    notify::sources::on_event(&state, &scanned(bare - 1)).await;
    let second = received(&got, 3).await;
    let text: Value = serde_json::from_str(&at(&second, "/botgood/sendMessage").2).unwrap();
    assert_eq!(text["text"], "🍿 1 new movie\nTenet");
}

/// Waits (up to 5 s) until the linked number is `state`.
async fn whatsapp_until(app: &Router, token: &str, state: &str) -> Value {
    for _ in 0..250 {
        let (status, got) = send(app, Method::GET, "/api/v1/server/whatsapp", token, None).await;
        assert_eq!(status, StatusCode::OK);
        if got["state"] == state {
            return got;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("WhatsApp never got {state}");
}

#[tokio::test]
async fn whatsapp_is_linked_by_admins_and_sends_to_people_and_groups() {
    let (state, app, owner, _url, _got, _data) = setup().await;
    let (_, lee) = create_user(&app, &owner, "lee", "user").await;
    for (method, uri) in [
        (Method::GET, "/api/v1/server/whatsapp"),
        (Method::POST, "/api/v1/server/whatsapp/link"),
        (Method::DELETE, "/api/v1/server/whatsapp"),
        (Method::GET, "/api/v1/server/whatsapp/groups"),
    ] {
        let (status, _) = send(&app, method, uri, &lee, Some(json!({}))).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{uri}");
    }

    // Nothing linked: the kind can't be added, and there are no groups.
    let (_, settings) = send(&app, Method::GET, "/api/v1/me/notifications", &lee, None).await;
    assert_eq!(settings["whatsapp_ready"], false);
    let phone = json!({ "kind": "whatsapp", "config": { "phone": "+41 79 123 45 67" } });
    let (status, said) = send(
        &app,
        Method::POST,
        "/api/v1/me/channels",
        &lee,
        Some(phone.clone()),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(
        said.to_string().contains("no WhatsApp number linked"),
        "{said}"
    );
    let (status, _) = send(
        &app,
        Method::GET,
        "/api/v1/server/whatsapp/groups",
        &owner,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (status, _) = send(
        &app,
        Method::POST,
        "/api/v1/server/whatsapp/link",
        &owner,
        Some(json!({ "phone": "12" })),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // An admin links: a QR code, then the number.
    let (status, linking) = send(
        &app,
        Method::POST,
        "/api/v1/server/whatsapp/link",
        &owner,
        Some(json!({})),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{linking}");
    assert_eq!(linking["state"], "linking");
    assert!(linking["qr"].is_string());
    let linked = whatsapp_until(&app, &owner, "connected").await;
    assert_eq!(linked["number"], "+15550100");
    let (status, _) = send(
        &app,
        Method::POST,
        "/api/v1/server/whatsapp/link",
        &owner,
        Some(json!({})),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);

    // A person's channel: a phone number in international format, sent to as such.
    let (_, settings) = send(&app, Method::GET, "/api/v1/me/notifications", &lee, None).await;
    assert_eq!(settings["whatsapp_ready"], true);
    for bad in [
        "079 123 45 67",
        "+41 79",
        "+41 79 123 45 67 89 01 23",
        "+41 abc 123 45",
    ] {
        let body = json!({ "kind": "whatsapp", "config": { "phone": bad } });
        let (status, _) = send(&app, Method::POST, "/api/v1/me/channels", &lee, Some(body)).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{bad}");
    }
    // A group is the server's to post in, not a person's.
    let group = json!({ "kind": "whatsapp", "config": { "group": "120363000000000001@g.us" } });
    let (status, _) = send(&app, Method::POST, "/api/v1/me/channels", &lee, Some(group)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, created) =
        send(&app, Method::POST, "/api/v1/me/channels", &lee, Some(phone)).await;
    assert_eq!(status, StatusCode::CREATED, "{created}");
    assert_eq!(created["config"], json!({ "phone": "+41791234567" }));
    assert_eq!(created["name"], "WhatsApp");
    let id = created["id"].as_i64().unwrap();
    let test = format!("/api/v1/me/channels/{id}/test");
    let (_, tested) = send(&app, Method::POST, &test, &lee, None).await;
    assert_eq!(tested["ok"], true, "{tested}");
    let sent = state.whatsapp.sent();
    assert_eq!(sent[0].0, "41791234567@s.whatsapp.net");
    assert!(
        sent[0]
            .1
            .contains("Test from Lithium\nNotifications reach you here"),
        "{:?}",
        sent[0]
    );

    // A server channel: one of the linked number's groups.
    let (status, groups) = send(
        &app,
        Method::GET,
        "/api/v1/server/whatsapp/groups",
        &owner,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(groups[0]["name"], "Family");
    let family = groups[0]["id"].as_str().unwrap();
    for bad in [
        json!({}),
        json!({ "group": "lithium" }),
        json!({ "phone": "+41791234567" }),
    ] {
        let body = json!({ "kind": "whatsapp", "config": bad });
        let (status, _) = send(
            &app,
            Method::POST,
            "/api/v1/server/channels",
            &owner,
            Some(body),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{bad}");
    }
    let body = json!({ "kind": "whatsapp", "name": "Family", "config": { "group": family } });
    let channel = server_channel(&app, &owner, body).await;
    let test = format!("/api/v1/server/channels/{}/test", channel["id"]);
    let (_, tested) = send(&app, Method::POST, &test, &owner, None).await;
    assert_eq!(tested["ok"], true, "{tested}");
    assert_eq!(state.whatsapp.sent()[1].0, family);

    // Unlinked: the channels fail, and say why.
    let (status, _) = send(
        &app,
        Method::DELETE,
        "/api/v1/server/whatsapp",
        &owner,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    whatsapp_until(&app, &owner, "unlinked").await;
    let test = format!("/api/v1/me/channels/{id}/test");
    let (_, tested) = send(&app, Method::POST, &test, &lee, None).await;
    assert_eq!(tested["ok"], false);
    assert_eq!(tested["error"], "No WhatsApp number is linked");
    let (_, listed) = send(&app, Method::GET, "/api/v1/me/channels", &lee, None).await;
    assert_eq!(listed[0]["last_error"], "No WhatsApp number is linked");
    assert_eq!(state.whatsapp.sent().len(), 2);
}

/// The stand-in's webhook posts as "path title: body", sorted, once `n` arrived.
async fn worded(got: &Received, n: usize) -> Vec<String> {
    let got = received(got, n).await;
    tokio::time::sleep(Duration::from_millis(150)).await;
    let mut seen: Vec<String> = got
        .iter()
        .filter(|(p, ..)| p != "/latest.json")
        .filter_map(|(p, _, b)| {
            let b: Value = serde_json::from_str(b).ok()?;
            Some(format!(
                "{p} {}: {}",
                b["title"].as_str()?,
                b["body"].as_str()?
            ))
        })
        .collect();
    seen.sort();
    seen
}

async fn scan_finished(state: &AppState, library: i64, after: i64, first: bool) {
    notify::sources::on_event(
        state,
        &json!({ "type": "library.scan", "data": { "library_id": library, "state": "finished", "added": 1, "after_item": after, "first": first } }),
    )
    .await;
}

async fn sql(state: &AppState, query: &str) {
    sqlx::query(sqlx::AssertSqlSafe(query.to_owned()))
        .execute(&state.db)
        .await
        .unwrap();
}

#[tokio::test]
async fn new_titles_are_told_as_each_may_see_and_chose() {
    let (state, app, owner, url, got, _data) = setup().await;
    let movies = create_library(&app, &owner, "movies", tempfile::tempdir().unwrap().path()).await
        ["id"]
        .as_i64()
        .unwrap();
    let shows =
        create_library(&app, &owner, "shows", tempfile::tempdir().unwrap().path()).await["id"]
            .as_i64()
            .unwrap();
    let music =
        create_library(&app, &owner, "music", tempfile::tempdir().unwrap().path()).await["id"]
            .as_i64()
            .unwrap();
    // Lee sees Movies and Shows, up to age 12, and skips horror; the owner keeps every default
    // but his own channel takes only Music.
    let lee = two_people(&state, &app, &owner, &url, movies).await;
    sql(&state, &format!("INSERT INTO library_access (library_id, user_id) VALUES ({shows}, {lee}), ({music}, {lee})")).await;
    sql(
        &state,
        &format!("UPDATE users SET max_age = 12 WHERE id = {lee}"),
    )
    .await;
    let lee_token = common::login(&app, "lee", common::PASSWORD).await;
    let lees_choice = json!({ "on": true, "kinds": { "library.new": true },
        "filters": { "skip_genres": ["Horror"], "libraries": [movies, music] } });
    let (status, saved) = send(
        &app,
        Method::PUT,
        "/api/v1/me/notifications",
        &lee_token,
        Some(lees_choice),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    assert_eq!(saved["filters"]["libraries"], json!([movies, music]));
    // Libraries stay off what is synced; another person's library is refused.
    let synced: String = sqlx::query_scalar("SELECT notifications FROM users WHERE id = ?")
        .bind(lee)
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert!(!synced.contains("libraries"), "{synced}");
    let hidden =
        create_library(&app, &owner, "other", tempfile::tempdir().unwrap().path()).await["id"]
            .as_i64()
            .unwrap();
    let (status, _) = send(
        &app,
        Method::PUT,
        "/api/v1/me/notifications",
        &lee_token,
        Some(json!({ "on": true, "filters": { "libraries": [hidden] } })),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let owners: Value = send(&app, Method::GET, "/api/v1/me/channels", &owner, None)
        .await
        .1;
    let owners = owners[0]["id"].as_i64().unwrap();
    let (status, _) = send(
        &app,
        Method::PATCH,
        &format!("/api/v1/me/channels/{owners}"),
        &owner,
        Some(json!({ "filters": { "libraries": [music] } })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    // Movies: one for all ages, one rated 16, one horror; the 16 waits for its details.
    let after = item(&state, movies, None, "movie", "Before", json!({})).await;
    let family = item(&state, movies, None, "movie", "Paddington", json!({})).await;
    let older = item(&state, movies, None, "movie", "Heat", json!({})).await;
    let scary = item(&state, movies, None, "movie", "Alien", json!({})).await;
    sql(&state, &format!("UPDATE items SET min_age = 6 WHERE id IN ({family}, {scary}); UPDATE items SET min_age = 16, metadata_status = 'pending' WHERE id = {older}; UPDATE items SET genres = '[\"Horror\"]' WHERE id = {scary}")).await;
    scan_finished(&state, movies, after, false).await;
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert!(
        worded(&got, 0).await.is_empty(),
        "nothing before Heat's details are in"
    );
    sql(
        &state,
        &format!("UPDATE items SET metadata_status = 'matched' WHERE id = {older}"),
    )
    .await;
    notify::sources::on_event(&state, &json!({ "type": "metadata.updated", "data": {} })).await;
    // Music: a new album by an artist already there.
    let artist = item(&state, music, None, "artist", "Daft Punk", json!({})).await;
    let album = item(&state, music, Some(artist), "album", "Discovery", json!({})).await;
    scan_finished(&state, music, album - 1, false).await;
    assert_eq!(
        worded(&got, 3).await,
        [
            "/lee 1 new Daft Punk album: Discovery",
            "/lee 1 new movie: Paddington",
            "/owner 1 new Daft Punk album: Discovery",
        ]
    );
    // Found again (moved files): not told twice.
    got.lock().unwrap().clear();
    sql(&state, &format!("DELETE FROM items WHERE id = {family}")).await;
    let again: i64 = sqlx::query_scalar(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, metadata_status, min_age, added_at)
         VALUES (?, 'movie', 'Paddington', 'Paddington', 'moved', 'matched', 6, '2026-01-01T00:00:00Z') RETURNING id",
    )
    .bind(movies)
    .fetch_one(&state.db)
    .await
    .unwrap();
    scan_finished(&state, movies, again - 1, false).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert!(worded(&got, 0).await.is_empty());
    // A first scan, in one line, to those who keep that library.
    let first = item(&state, music, Some(artist), "album", "Homework", json!({})).await;
    item(
        &state,
        music,
        Some(artist),
        "album",
        "Human After All",
        json!({}),
    )
    .await;
    scan_finished(&state, music, first - 1, true).await;
    assert_eq!(
        worded(&got, 2).await,
        [
            "/lee My music is ready: 2 titles",
            "/owner My music is ready: 2 titles"
        ]
    );
}

#[tokio::test]
async fn server_channels_choose_genres_and_what_is_new() {
    let (state, app, owner, url, got, _data) = setup().await;
    let shows =
        create_library(&app, &owner, "shows", tempfile::tempdir().unwrap().path()).await["id"]
            .as_i64()
            .unwrap();
    let created = server_channel(
        &app,
        &owner,
        json!({ "kind": "webhook", "secret": format!("{url}/server"), "kinds": ["library.new"],
                "filters": { "skip_genres": ["Reality"], "announce": { "seasons": false } } }),
    )
    .await;
    assert_eq!(created["filters"]["skip_genres"], json!(["Reality"]));
    let old = item(&state, shows, None, "show", "Severance", json!({})).await;
    let after = item(&state, shows, Some(old), "season", "Season 1", json!({})).await;
    item(&state, shows, Some(old), "season", "Season 2", json!({})).await;
    let reality = item(&state, shows, None, "show", "Love Island", json!({})).await;
    sql(
        &state,
        &format!("UPDATE items SET genres = '[\"Reality\"]' WHERE id = {reality}"),
    )
    .await;
    item(&state, shows, None, "show", "Andor", json!({})).await;
    scan_finished(&state, shows, after, false).await;
    assert_eq!(worded(&got, 1).await, ["/server 1 new show: Andor"]);
}

#[tokio::test]
async fn a_persons_channels_stay_off_the_servers_network() {
    let (mut state, _data) = common::state().await;
    state.notify = Arc::new(Notifier {
        retry_after: Duration::ZERO,
        ..Notifier::default()
    });
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (_, user) = create_user(&app, &owner, "lee", "user").await;
    for address in [
        "http://192.168.1.1/hook",
        "http://127.0.0.1:9/x",
        "http://[::1]/x",
        "http://localhost/x",
    ] {
        let (status, body) = send(
            &app,
            Method::POST,
            "/api/v1/me/channels",
            &user,
            Some(json!({ "kind": "webhook", "secret": address })),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{address}");
        assert!(
            body["detail"]
                .as_str()
                .unwrap_or_default()
                .contains("own network"),
            "{body}"
        );
    }
    let (status, _) = send(
        &app,
        Method::POST,
        "/api/v1/me/channels",
        &user,
        Some(json!({ "kind": "ntfy", "config": { "topic": "t", "server": "http://10.0.0.2" } })),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    // Admins may (a home ntfy, for one).
    let (status, _) = send(
        &app,
        Method::POST,
        "/api/v1/me/channels",
        &owner,
        Some(json!({ "kind": "webhook", "secret": "http://192.168.1.1/hook" })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    // Saved before (or a name that resolves elsewhere later): not sent to either.
    let id = channel(
        &app,
        &user,
        json!({ "kind": "webhook", "secret": "https://example.com/hook" }),
    )
    .await;
    let sealed = state.shares.secrets.seal("http://127.0.0.1:9/x").unwrap();
    sqlx::query("UPDATE notification_channels SET secret = ? WHERE id = ?")
        .bind(sealed)
        .bind(id)
        .execute(&state.db)
        .await
        .unwrap();
    let (_, tested) = send(
        &app,
        Method::POST,
        &format!("/api/v1/me/channels/{id}/test"),
        &user,
        None,
    )
    .await;
    assert_eq!(tested["ok"], false);
    assert_eq!(tested["error"], notify::channels::OWN_NETWORK);
    // "This device" with no app open says so.
    let device = channel(&app, &user, json!({ "kind": "device" })).await;
    let (_, tested) = send(
        &app,
        Method::POST,
        &format!("/api/v1/me/channels/{device}/test"),
        &user,
        None,
    )
    .await;
    assert_eq!(tested["error"], "No app open on this device");
}

#[tokio::test]
async fn a_title_arriving_in_parts_is_told_once() {
    let (mut state, app, owner, url, got, _data) = setup().await;
    // A real wait for quiet, short enough for a test.
    state.notify = Arc::new(Notifier {
        telegram_api: url.clone(),
        ntfy_server: url.clone(),
        update_feed: format!("{url}/latest.json"),
        retry_after: Duration::ZERO,
        local_ok: true,
        quiet: Duration::from_secs(2),
        ..Notifier::default()
    });
    let shows =
        create_library(&app, &owner, "shows", tempfile::tempdir().unwrap().path()).await["id"]
            .as_i64()
            .unwrap();
    let lee = two_people(&state, &app, &owner, &url, shows).await;
    server_channel(
        &app,
        &owner,
        json!({ "kind": "webhook", "secret": format!("{url}/server") }),
    )
    .await;
    // A show already there, and Lee's accepted request for a new one.
    let severance = item(&state, shows, None, "show", "Severance", json!({})).await;
    let s1 = item(
        &state,
        shows,
        Some(severance),
        "season",
        "Season 1",
        json!({}),
    )
    .await;
    let before = item(&state, shows, Some(s1), "episode", "Pilot", json!({})).await;
    sqlx::query(
        "INSERT INTO requests (user_id, kind, provider, provider_id, title, status, created_at)
         VALUES (?, 'show', 'tmdb', '77', 'Mystery Lane', 'accepted', '2026-01-01T00:00:00Z')",
    )
    .bind(lee)
    .execute(&state.db)
    .await
    .unwrap();

    // Two downloads, a scan each: the show with its first season, then its second season.
    let lane = item(
        &state,
        shows,
        None,
        "show",
        "Mystery Lane",
        json!({ "tmdb": "77" }),
    )
    .await;
    let one = item(&state, shows, Some(lane), "season", "Season 1", json!({})).await;
    for title in ["The Gate", "The Well"] {
        item(&state, shows, Some(one), "episode", title, json!({})).await;
    }
    scan_finished(&state, shows, before, false).await;
    let two = item(&state, shows, Some(lane), "season", "Season 2", json!({})).await;
    item(&state, shows, Some(two), "episode", "The Return", json!({})).await;
    // And a new episode of the show already there.
    item(&state, shows, Some(s1), "episode", "Half Loop", json!({})).await;
    scan_finished(&state, shows, two - 1, false).await;
    tokio::time::sleep(Duration::from_millis(500)).await;
    // Only Lee's own "Request available" so far: the rest waits for the library to go quiet.
    assert_eq!(
        told(&got, 1).await,
        ["/lee request.available Request available"]
    );

    tokio::time::sleep(Duration::from_secs(3)).await;
    notify::sources::flush_new(&state).await.unwrap();
    assert_eq!(
        told(&got, 5).await,
        [
            "/lee library.new 1 new show",
            "/lee request.available Request available",
            "/owner library.new 1 new show",
            // Severance's: nobody follows it, so only the server's channels hear of it.
            "/server episode.new 1 new Severance episode",
            "/server library.new 1 new show",
        ]
    );
    let server: Vec<String> = got
        .lock()
        .unwrap()
        .iter()
        .filter(|(p, ..)| p == "/server")
        .map(|(.., b)| b.clone())
        .collect();
    assert!(
        server
            .iter()
            .any(|b| b.contains("\"body\":\"Mystery Lane\"")),
        "{server:?}"
    );
    assert!(
        server.iter().any(|b| b.contains("\"body\":\"Severance\"")),
        "{server:?}"
    );

    // A part arriving after that is told on its own.
    got.lock().unwrap().clear();
    let three = item(&state, shows, Some(lane), "season", "Season 3", json!({})).await;
    item(&state, shows, Some(three), "episode", "The End", json!({})).await;
    scan_finished(&state, shows, three - 1, false).await;
    tokio::time::sleep(Duration::from_secs(3)).await;
    notify::sources::flush_new(&state).await.unwrap();
    let again = told(&got, 3).await;
    assert!(
        again.contains(&"/server library.new 1 new Mystery Lane season".to_owned()),
        "{again:?}"
    );
    assert!(
        again.iter().all(|t| !t.contains("episode.new")),
        "{again:?}"
    );
}

#[tokio::test]
async fn a_new_episode_is_told_once_by_its_number() {
    let (state, app, owner, url, got, _data) = setup().await;
    let shows =
        create_library(&app, &owner, "shows", tempfile::tempdir().unwrap().path()).await["id"]
            .as_i64()
            .unwrap();
    server_channel(
        &app,
        &owner,
        json!({ "kind": "webhook", "secret": format!("{url}/server") }),
    )
    .await;
    let numbered = |id: i64, n: i64| {
        let state = state.clone();
        async move {
            sqlx::query("UPDATE items SET index_number = ? WHERE id = ?")
                .bind(n)
                .bind(id)
                .execute(&state.db)
                .await
                .unwrap();
        }
    };
    let server = || -> Vec<(String, String)> {
        got.lock()
            .unwrap()
            .iter()
            .filter(|(p, ..)| p == "/server")
            .map(|(.., b)| {
                let b: Value = serde_json::from_str(b).unwrap();
                (
                    b["title"].as_str().unwrap().to_owned(),
                    b["body"].as_str().unwrap().to_owned(),
                )
            })
            .collect()
    };
    // A new show with its first episode: one line, naming the episode.
    let dexter = item(&state, shows, None, "show", "Dexter", json!({})).await;
    let season = item(&state, shows, Some(dexter), "season", "Season 1", json!({})).await;
    numbered(season, 1).await;
    let pilot = item(&state, shows, Some(season), "episode", "Pilot", json!({})).await;
    numbered(pilot, 1).await;
    scan_finished(&state, shows, dexter - 1, false).await;
    received(&got, 1).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(
        server(),
        [("1 new Dexter episode".to_owned(), "S01E01".to_owned())]
    );

    // Its file replaced: the episode is found again, and not told again.
    got.lock().unwrap().clear();
    sql(&state, &format!("DELETE FROM items WHERE id = {pilot}")).await;
    let again = item(&state, shows, Some(season), "episode", "Pilot", json!({})).await;
    numbered(again, 1).await;
    // The next episode is told on its own, by its number.
    let next = item(&state, shows, Some(season), "episode", "Two", json!({})).await;
    numbered(next, 2).await;
    scan_finished(&state, shows, again - 1, false).await;
    received(&got, 1).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(
        server(),
        [("1 new Dexter episode".to_owned(), "S01E02".to_owned())]
    );
}

#[tokio::test]
async fn a_shows_downloads_are_told_together_naming_their_episodes() {
    let (mut state, app, owner, url, got, _data) = setup().await;
    state.notify = Arc::new(Notifier {
        retry_after: Duration::ZERO,
        local_ok: true,
        quiet: Duration::from_secs(2),
        ..Notifier::default()
    });
    let shows =
        create_library(&app, &owner, "shows", tempfile::tempdir().unwrap().path()).await["id"]
            .as_i64()
            .unwrap();
    two_people(&state, &app, &owner, &url, shows).await;
    let imported = async |download: i64| {
        notify::sources::downloaded(&state, download).await.unwrap();
        notify::sources::on_event(
            &state,
            &json!({ "type": "download.imported", "data": { "id": download } }),
        )
        .await;
    };

    // Three episodes, one of them imported twice, and a movie: the movie is told at once.
    let mut wire = Vec::new();
    for episodes in ["[1]", "[2]", "[3]", "[2]"] {
        wire.push(wanted_download(&state, shows, "The Wire", Some((1, episodes))).await);
    }
    sql(&state, "INSERT INTO wanted_episodes (wanted_id, season, episode, title) SELECT id, 1, 5, 'The Pager' FROM wanted WHERE title = 'The Wire'").await;
    for download in &wire {
        imported(*download).await;
    }
    imported(wanted_download(&state, shows, "Dune", None).await).await;
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(worded(&got, 1).await, ["/owner Downloaded: Dune"]);

    // Quiet: the show's episodes in one notice.
    tokio::time::sleep(Duration::from_secs(3)).await;
    notify::sources::flush_downloads(&state).await.unwrap();
    assert_eq!(
        worded(&got, 2).await,
        [
            "/owner Downloaded: Dune",
            "/owner Downloaded: The Wire, S1 E1–E3"
        ]
    );

    // One episode later: told on its own, with its title. Lee, not an admin, never hears of them.
    got.lock().unwrap().clear();
    imported(wanted_download(&state, shows, "The Wire", Some((1, "[5]"))).await).await;
    tokio::time::sleep(Duration::from_secs(3)).await;
    notify::sources::flush_downloads(&state).await.unwrap();
    assert_eq!(
        worded(&got, 1).await,
        ["/owner Downloaded: The Wire, S1 E5: The Pager"]
    );
}
