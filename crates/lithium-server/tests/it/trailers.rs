use axum::body::Body;
use axum::http::{Method, Request, StatusCode};
use lithium_server::build_router;
use serde_json::Value;
use tower::ServiceExt;

use crate::common::{self, call, create_library, create_user, json, sample_video, setup_owner};

async fn movie(app: &axum::Router, token: &str, library: i64) -> Value {
    let items = json(
        call(
            app,
            Method::GET,
            &format!("/api/v1/libraries/{library}/items"),
            Some(token),
            None,
        )
        .await,
    )
    .await;
    let id = items["items"][0]["id"].as_i64().unwrap();
    json(
        call(
            app,
            Method::GET,
            &format!("/api/v1/items/{id}"),
            Some(token),
            None,
        )
        .await,
    )
    .await
}

async fn range(app: &axum::Router, url: &str) -> (StatusCode, Option<String>) {
    let request = Request::get(url)
        .header("range", "bytes=0-99")
        .body(Body::empty())
        .unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    (
        response.status(),
        response
            .headers()
            .get("content-type")
            .map(|v| v.to_str().unwrap().to_owned()),
    )
}

#[tokio::test]
async fn a_local_trailer_is_the_title_s_trailer_not_a_copy() {
    let (state, _data) = common::state().await;
    let media = tempfile::tempdir().unwrap();
    let folder = media.path().join("Heat (1995)");
    if !sample_video(&folder.join("Heat (1995).mp4"))
        || !sample_video(&folder.join("Heat (1995)-trailer.mp4"))
    {
        return;
    }
    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;
    let library = create_library(&app, &token, "movies", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;

    let heat = movie(&app, &token, library).await;
    assert_eq!(heat["files"].as_array().unwrap().len(), 1, "{heat}");
    assert_eq!(heat["files"][0]["file_name"], "Heat (1995).mp4");
    assert_eq!(
        heat["trailer"],
        serde_json::json!({ "local": true, "youtube": null })
    );

    let id = heat["id"].as_i64().unwrap();
    let response = call(
        &app,
        Method::POST,
        &format!("/api/v1/items/{id}/trailer"),
        Some(&token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let url = json(response).await["url"].as_str().unwrap().to_owned();
    let (status, kind) = range(&app, &url).await;
    assert_eq!(status, StatusCode::PARTIAL_CONTENT);
    assert_eq!(kind.as_deref(), Some("video/mp4"));
    assert_eq!(
        range(&app, "/api/v1/trailers/nope.mp4").await.0,
        StatusCode::NOT_FOUND
    );

    // Someone who can't see the library can't ask for it.
    let (_, other) = create_user(&app, &token, "other", "user").await;
    let response = call(
        &app,
        Method::POST,
        &format!("/api/v1/items/{id}/trailer"),
        Some(&other),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn a_youtube_trailer_is_fetched_by_the_server() {
    let (state, data) = common::state().await;
    let media = tempfile::tempdir().unwrap();
    let fixture = data.path().join("fixture.mp4");
    if !sample_video(&media.path().join("Heat (1995)/Heat (1995).mp4")) || !sample_video(&fixture) {
        return;
    }
    // A stand-in yt-dlp: copies the fixture where `-o` says, and notes the video asked for.
    let fake = data.path().join("yt-dlp");
    let asked = data.path().join("asked");
    std::fs::write(
        &fake,
        format!(
            "#!/bin/sh\nwhile [ $# -gt 0 ]; do case \"$1\" in -o) shift; out=\"$1\";; https://*) echo \"$1\" > '{}';; esac; shift; done\ncp '{}' \"$out\"\n",
            asked.display(),
            fixture.display()
        ),
    )
    .unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&fake, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    // SAFETY: nextest runs each test in its own process.
    unsafe { std::env::set_var("LITHIUM_YTDLP", &fake) };

    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;
    let library = create_library(&app, &token, "movies", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let id = movie(&app, &token, library).await["id"].as_i64().unwrap();
    // Without a trailer: nothing to prepare.
    assert_eq!(movie(&app, &token, library).await["trailer"], Value::Null);
    let response = call(
        &app,
        Method::POST,
        &format!("/api/v1/items/{id}/trailer"),
        Some(&token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);

    sqlx::query("UPDATE items SET trailer_key = 'abc123' WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await
        .unwrap();
    assert_eq!(
        movie(&app, &token, library).await["trailer"],
        serde_json::json!({ "local": false, "youtube": "abc123" })
    );
    let response = call(
        &app,
        Method::POST,
        &format!("/api/v1/items/{id}/trailer"),
        Some(&token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let url = json(response).await["url"].as_str().unwrap().to_owned();
    assert_eq!(
        std::fs::read_to_string(&asked).unwrap().trim(),
        "https://www.youtube.com/watch?v=abc123"
    );
    assert_eq!(range(&app, &url).await.0, StatusCode::PARTIAL_CONTENT);
}
