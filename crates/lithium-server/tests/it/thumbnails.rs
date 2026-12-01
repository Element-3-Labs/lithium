use crate::common;

use std::process::Command;
use std::time::Duration;

use axum::http::{Method, StatusCode};
use common::{call, create_library, create_user, json, setup_owner, text_bytes};
use lithium_server::build_router;
use serde_json::json;

/// 25 s of 320x240 video with a keyframe every second. `false` without ffmpeg.
fn sample(path: &std::path::Path) -> bool {
    let status = Command::new("ffmpeg")
        .args(["-v", "error", "-y", "-f", "lavfi", "-i"])
        .arg("testsrc=duration=25:size=320x240:rate=24")
        .args(["-c:v", "libx264", "-preset", "ultrafast", "-g", "24"])
        .args(["-pix_fmt", "yuv420p"])
        .arg(path)
        .status();
    match status {
        Ok(s) => {
            assert!(s.success());
            true
        }
        Err(_) => {
            eprintln!("ffmpeg not found; skipping");
            false
        }
    }
}

#[tokio::test]
async fn thumbnails_are_made_in_the_background_and_served() {
    let media = tempfile::tempdir().unwrap();
    if !sample(&media.path().join("Test Pattern (2024).mkv")) {
        return;
    }
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let library = create_library(&app, &owner, "movies", media.path()).await;
    let library_id = library["id"].as_i64().unwrap();
    state.scanner.wait_idle(library_id).await;
    let items = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/libraries/{library_id}/items"),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    let item = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/items/{}", items["items"][0]["id"]),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    let file = item["files"][0]["id"].as_i64().unwrap();
    let uri = format!("/api/v1/files/{file}/thumbnails");

    // Nothing yet: 404, and the file is queued first.
    let response = call(&app, Method::GET, &uri, Some(&owner), None).await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);

    lithium_server::analysis::spawn(state.clone());
    let mut layout = None;
    for _ in 0..300 {
        let response = call(&app, Method::GET, &uri, Some(&owner), None).await;
        if response.status() == StatusCode::OK {
            layout = Some(json(response).await);
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    let layout = layout.expect("thumbnails made within 30 s");
    assert_eq!(layout["interval"], 10);
    assert_eq!(
        (layout["width"].as_i64(), layout["height"].as_i64()),
        (Some(320), Some(240))
    );
    assert_eq!(
        (layout["columns"].as_i64(), layout["rows"].as_i64()),
        (Some(10), Some(10))
    );
    // 25 s: tiles at 0, 10 and maybe 20 s (FFmpeg drops a last frame it can't fill).
    let count = layout["count"].as_i64().unwrap();
    assert!((2..=3).contains(&count), "{count} tiles");
    assert_eq!(layout["sheets"], json!([format!("{uri}/0")]));

    let response = call(&app, Method::GET, &format!("{uri}/0"), Some(&owner), None).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["content-type"], "image/jpeg");
    assert!(text_bytes(response).await.starts_with(&[0xFF, 0xD8]));
    let response = call(&app, Method::GET, &format!("{uri}/1"), Some(&owner), None).await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);

    // A user without this library sees neither the layout nor the sheets.
    let (sam_id, sam) = create_user(&app, &owner, "sam", "user").await;
    let access = format!("/api/v1/users/{sam_id}/libraries");
    let body = json!({ "library_ids": [] });
    let response = call(&app, Method::PUT, &access, Some(&owner), Some(body)).await;
    assert_eq!(response.status(), StatusCode::OK);
    for path in [uri.clone(), format!("{uri}/0")] {
        let response = call(&app, Method::GET, &path, Some(&sam), None).await;
        assert_eq!(response.status(), StatusCode::NOT_FOUND, "{path}");
    }
    let response = call(&app, Method::GET, &uri, None, None).await;
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
}
