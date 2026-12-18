//! Casting: targeted events, receivers, and playing on another screen for its caster.

use crate::common;
use crate::events::{connect, next_json, serve};

use std::time::Duration;

use futures_util::StreamExt;
use lithium_server::build_router;
use serde_json::json;
use tokio::time::timeout;

/// The id of the device session holding `token`'s sign-in (the newest of the owner's).
async fn newest_session(state: &lithium_server::AppState) -> i64 {
    sqlx::query_scalar("SELECT max(id) FROM sessions")
        .fetch_one(&state.db)
        .await
        .unwrap()
}

#[tokio::test]
async fn targeted_events_reach_only_their_sessions() {
    let (state, _dir) = common::state().await;
    let server = serve(state.clone()).await;
    let first_session = newest_session(&state).await;
    // A second device of the same account.
    let second_token = common::login(
        &build_router(state.clone(), None),
        "owner",
        common::PASSWORD,
    )
    .await;
    let second = (server.0, second_token);
    let mut a = connect(&server).await;
    let mut b = connect(&second).await;
    assert_eq!(next_json(&mut a).await["type"], "hello");
    assert_eq!(next_json(&mut b).await["type"], "hello");

    state
        .events
        .publish_to(&[first_session], "cast.play", json!({ "item_id": 1 }));
    state
        .events
        .publish("library.scan", json!({ "library_id": 2 }));

    // The first device gets both (in any order: they travel apart); the second only the broadcast.
    let mut got = vec![
        next_json(&mut a).await["type"].clone(),
        next_json(&mut a).await["type"].clone(),
    ];
    got.sort_by_key(|t| t.to_string());
    assert_eq!(got, [json!("cast.play"), json!("library.scan")]);
    assert_eq!(next_json(&mut b).await["type"], "library.scan");
    let nothing = timeout(Duration::from_millis(300), b.next()).await;
    assert!(nothing.is_err(), "the second device got more: {nothing:?}");
}

/// Lists receivers as `token`.
async fn receivers(app: &axum::Router, token: &str) -> serde_json::Value {
    common::json(
        common::call(
            app,
            axum::http::Method::GET,
            "/api/v1/cast/receivers",
            Some(token),
            None,
        )
        .await,
    )
    .await
}

#[tokio::test]
async fn the_household_sees_its_screens_and_friends_do_not() {
    use futures_util::SinkExt;
    use tokio_tungstenite::tungstenite::Message;

    let (state, _dir) = common::state().await;
    let server = serve(state.clone()).await;
    let app = build_router(state.clone(), None);
    let (_, sam) = common::create_user(&app, &server.1, "sam", "user").await;
    let (_, friend) = crate::users::remote_user(&state, "adam").await;

    // The owner's TV announces itself.
    let mut tv = connect(&server).await;
    next_json(&mut tv).await;
    tv.send(Message::Text(
        json!({ "type": "receiver", "data": { "name": "Living room TV", "kind": "tv" } })
            .to_string()
            .into(),
    ))
    .await
    .unwrap();
    let listed = || async {
        for _ in 0..50 {
            let found = receivers(&app, &sam).await;
            if found.as_array().is_some_and(|r| !r.is_empty()) {
                return found;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        receivers(&app, &sam).await
    };
    let found = listed().await;
    assert_eq!(found[0]["name"], "Living room TV");
    assert_eq!(found[0]["kind"], "tv");
    assert_eq!(found[0]["this_device"], false);
    // The TV itself sees it as its own.
    assert_eq!(receivers(&app, &server.1).await[0]["this_device"], true);
    // A friend sees nothing; a friend's own announcement is ignored.
    assert_eq!(receivers(&app, &friend).await, json!([]));

    // Closed: gone.
    tv.close(None).await.unwrap();
    drop(tv);
    let mut gone = false;
    for _ in 0..100 {
        if receivers(&app, &sam).await == json!([]) {
            gone = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert!(gone, "the closed TV is still listed");
}

/// Announces the device holding `client` as a TV and waits until `token` sees it listed.
async fn announce_tv(client: &mut crate::events::Client, app: &axum::Router, token: &str) -> i64 {
    use futures_util::SinkExt;
    client
        .send(tokio_tungstenite::tungstenite::Message::Text(
            json!({ "type": "receiver", "data": { "name": "TV", "kind": "tv" } })
                .to_string()
                .into(),
        ))
        .await
        .unwrap();
    for _ in 0..100 {
        if let Some(id) = receivers(app, token).await[0]["id"].as_i64() {
            return id;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("the TV never got listed");
}

async fn post(
    app: &axum::Router,
    uri: &str,
    token: &str,
    body: serde_json::Value,
) -> axum::response::Response {
    common::call(app, axum::http::Method::POST, uri, Some(token), Some(body)).await
}

#[tokio::test]
async fn a_cast_movie_plays_reports_and_obeys_as_its_caster() {
    crate::common::keep_progress_of_short_films();
    use axum::http::StatusCode;

    let media = tempfile::tempdir().unwrap();
    if !crate::transcode::sample_mkv(&media.path().join("Test Pattern (2024).mkv")) {
        return;
    }
    let (state, _dir) = common::state().await;
    let server = serve(state.clone()).await;
    let app = build_router(state.clone(), None);
    let owner = server.1.clone();
    let library = common::create_library(&app, &owner, "movies", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let item: i64 = sqlx::query_scalar("SELECT id FROM items WHERE kind = 'movie'")
        .fetch_one(&state.db)
        .await
        .unwrap();

    // The owner's phone hears back; Sam's TV is the receiver.
    let mut phone = connect(&server).await;
    next_json(&mut phone).await;
    let (sam_id, sam) = common::create_user(&app, &owner, "sam", "user").await;
    let mut tv = connect(&(server.0, sam.clone())).await;
    next_json(&mut tv).await;
    let receiver = announce_tv(&mut tv, &app, &sam).await;

    let play = format!("/api/v1/cast/{receiver}/play");
    let response = post(
        &app,
        &play,
        &owner,
        json!({ "item_id": item, "start": 2.0 }),
    )
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    let event = next_json(&mut tv).await;
    assert_eq!(event["type"], "cast.play");
    assert_eq!(event["data"]["item"]["id"], item);
    assert_eq!(event["data"]["start"], 2.0);
    let grant = event["data"]["grant"].as_str().unwrap().to_owned();
    let grant_uri = format!("/api/v1/cast/grants/{grant}/playback");
    let request = json!({ "capabilities": crate::transcode::chrome(), "start": 2.0 });

    // Another device (the owner's own) can't use the grant.
    let response = post(&app, &grant_uri, &owner, request.clone()).await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);

    // The TV starts it, as the owner.
    let response = post(&app, &grant_uri, &sam, request).await;
    assert_eq!(response.status(), StatusCode::OK);
    let session = common::json(response).await;
    let session = state
        .transcoder
        .get(session["session_id"].as_str().unwrap())
        .unwrap();
    let owner_id: i64 = sqlx::query_scalar("SELECT id FROM users WHERE username = 'owner'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(session.user_id, owner_id);

    // The TV reports: the position becomes the owner's progress (not Sam's), and the phone hears it.
    let report = |position: f64, stopped: bool| {
        json!({ "grant": grant, "position": position, "duration": 6.0, "paused": false,
                "stopped": stopped, "volume": 1.0, "audio_stream": 1, "subtitle_stream": null })
    };
    let put = |body: serde_json::Value| {
        common::call(
            &app,
            axum::http::Method::PUT,
            "/api/v1/cast/state",
            Some(&sam),
            Some(body),
        )
    };
    assert_eq!(
        put(report(3.0, false)).await.status(),
        StatusCode::NO_CONTENT
    );
    let progress = |user: i64| {
        let db = state.db.clone();
        async move {
            sqlx::query_scalar::<_, f64>(
                // The play history: a few seconds is a look, which keeps no resume position.
                "SELECT last_position FROM plays WHERE user_id = ? AND item_id = ? ORDER BY id DESC LIMIT 1",
            )
            .bind(user)
            .bind(item)
            .fetch_optional(&db)
            .await
            .unwrap()
        }
    };
    assert_eq!(progress(owner_id).await, Some(3.0));
    assert_eq!(progress(sam_id).await, None);
    let heard = next_json(&mut phone).await;
    assert_eq!(heard["type"], "cast.state");
    assert_eq!(heard["data"]["receiver"], receiver);
    assert_eq!(heard["data"]["state"]["position"], 3.0);
    assert_eq!(receivers(&app, &owner).await[0]["playing"]["item_id"], item);

    // Pause from the phone reaches the TV; Robin (another local account) can't control it.
    let control = format!("/api/v1/cast/{receiver}/control");
    let response = post(&app, &control, &owner, json!({ "action": "pause" })).await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    let command = next_json(&mut tv).await;
    assert_eq!(command["type"], "cast.control");
    assert_eq!(command["data"], json!({ "action": "pause" }));
    let (_, robin) = common::create_user(&app, &owner, "robin", "user").await;
    let response = post(
        &app,
        &control,
        &robin,
        json!({ "action": "seek", "value": 1.0 }),
    )
    .await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);

    // Stopped at 4 s: saved, and the cast is over.
    assert_eq!(
        put(report(4.0, true)).await.status(),
        StatusCode::NO_CONTENT
    );
    assert_eq!(progress(owner_id).await, Some(4.0));
    assert_eq!(
        put(report(4.0, false)).await.status(),
        StatusCode::NOT_FOUND
    );
    let response = post(&app, &control, &owner, json!({ "action": "play" })).await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);

    // A kid limited to 12 can't cast a movie rated 16.
    sqlx::query("UPDATE items SET min_age = 16 WHERE id = ?")
        .bind(item)
        .execute(&state.db)
        .await
        .unwrap();
    let (kid_id, kid) = common::create_user(&app, &owner, "kid", "user").await;
    common::call(
        &app,
        axum::http::Method::PATCH,
        &format!("/api/v1/users/{kid_id}"),
        Some(&owner),
        Some(json!({ "max_age": 12 })),
    )
    .await;
    let response = post(&app, &play, &kid, json!({ "item_id": item })).await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);

    // A friend's account is refused.
    let (_, friend) = crate::users::remote_user(&state, "adam").await;
    let response = post(&app, &play, &friend, json!({ "item_id": item })).await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
}

/// `method uri` as `token`, sent to `host`.
async fn call_on(
    app: &axum::Router,
    method: axum::http::Method,
    uri: &str,
    host: &str,
    token: &str,
    body: Option<serde_json::Value>,
) -> serde_json::Value {
    use tower::ServiceExt;
    let request = axum::http::Request::builder()
        .method(method)
        .uri(uri)
        .header("host", host)
        .header("authorization", format!("Bearer {token}"))
        .header("content-type", "application/json")
        .body(axum::body::Body::from(
            body.map(|b| b.to_string()).unwrap_or_default(),
        ))
        .unwrap();
    common::json(app.clone().oneshot(request).await.unwrap()).await
}

#[tokio::test]
async fn devices_get_the_lan_address_and_absolute_session_urls() {
    let media = tempfile::tempdir().unwrap();
    if !crate::transcode::sample_mkv(&media.path().join("Test Pattern (2024).mkv")) {
        return;
    }
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = common::setup_owner(&app).await;
    let get = axum::http::Method::GET;
    let found = call_on(
        &app,
        get.clone(),
        "/api/v1/cast/lan",
        "10.0.0.5:8096",
        &owner,
        None,
    )
    .await;
    assert_eq!(found["url"], "http://10.0.0.5:8096");
    let (_, friend) = crate::users::remote_user(&state, "adam").await;
    let found = call_on(
        &app,
        get.clone(),
        "/api/v1/cast/lan",
        "10.0.0.5:8096",
        &friend,
        None,
    )
    .await;
    assert!(found["url"].is_null());

    // An admin's "Address on your home network" wins over the one found.
    let put = axum::http::Method::PUT;
    let home = serde_json::json!({ "home_address": "192.168.1.9:8730/" });
    let settings = call_on(
        &app,
        put.clone(),
        "/api/v1/settings/server",
        "10.0.0.5:8096",
        &owner,
        Some(home),
    )
    .await;
    assert_eq!(settings["home_address"], "http://192.168.1.9:8730");
    let found = call_on(
        &app,
        get.clone(),
        "/api/v1/cast/lan",
        "10.0.0.5:8096",
        &owner,
        None,
    )
    .await;
    assert_eq!(found["url"], "http://192.168.1.9:8730");
    let cleared = serde_json::json!({ "home_address": "" });
    call_on(
        &app,
        put,
        "/api/v1/settings/server",
        "10.0.0.5:8096",
        &owner,
        Some(cleared),
    )
    .await;

    let library = common::create_library(&app, &owner, "movies", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let file: i64 = sqlx::query_scalar("SELECT id FROM media_files LIMIT 1")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let uri = format!("/api/v1/files/{file}/playback");
    let post = axum::http::Method::POST;
    let request =
        |lan: bool| Some(json!({ "capabilities": crate::transcode::chrome(), "lan": lan }));
    let session = call_on(
        &app,
        post.clone(),
        &uri,
        "10.0.0.5:8096",
        &owner,
        request(true),
    )
    .await;
    let url = session["url"].as_str().unwrap();
    assert!(
        url.starts_with("http://10.0.0.5:8096/api/v1/playback/"),
        "{url}"
    );
    let subtitle = session["subtitle_tracks"][0]["url"].as_str().unwrap();
    assert!(
        subtitle.starts_with("http://10.0.0.5:8096/api/v1/playback/"),
        "{subtitle}"
    );
    let session = call_on(&app, post, &uri, "10.0.0.5:8096", &owner, request(false)).await;
    assert!(
        session["url"]
            .as_str()
            .unwrap()
            .starts_with("/api/v1/playback/")
    );
}
