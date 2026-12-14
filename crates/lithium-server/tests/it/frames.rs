use crate::common;

use std::process::Command;

use axum::http::{Method, StatusCode};
use common::{call, create_library, create_user, json, setup_owner, text_bytes};
use lithium_server::build_router;
use serde_json::json;

/// 25 s of 640x480 video with a keyframe every 2 s. `false` without ffmpeg.
fn sample(path: &std::path::Path) -> bool {
    let status = Command::new("ffmpeg")
        .args(["-v", "error", "-y", "-f", "lavfi", "-i"])
        .arg("testsrc=duration=25:size=640x480:rate=24")
        .args(["-c:v", "libx264", "-preset", "ultrafast", "-g", "48"])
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

/// Width and height from a baseline JPEG's SOF0 marker.
fn jpeg_size(bytes: &[u8]) -> (u16, u16) {
    let at = bytes
        .windows(2)
        .position(|w| w == [0xFF, 0xC0])
        .expect("SOF0");
    let read = |i: usize| u16::from_be_bytes([bytes[at + i], bytes[at + i + 1]]);
    (read(7), read(5))
}

/// Every file under `dir`, to show nothing was stored.
fn files(dir: &std::path::Path) -> Vec<String> {
    walkdir(dir)
        .into_iter()
        .filter(|p| !p.contains("lithium.db"))
        .collect()
}

fn walkdir(dir: &std::path::Path) -> Vec<String> {
    let mut out = Vec::new();
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = entry.path();
        if path.is_dir() {
            out.extend(walkdir(&path));
        } else {
            out.push(path.to_string_lossy().into_owned());
        }
    }
    out.sort();
    out
}

#[tokio::test]
async fn seek_frames_are_made_on_demand_and_never_stored() {
    let media = tempfile::tempdir().unwrap();
    if !sample(&media.path().join("Test Pattern (2024).mkv")) {
        return;
    }
    let (state, data) = common::state().await;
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
    let uri = |t: &str| format!("/api/v1/files/{file}/frame?t={t}");
    let before = files(data.path());

    // A frame 320 px wide, cached by the client only.
    let response = call(&app, Method::GET, &uri("12"), Some(&owner), None).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["content-type"], "image/jpeg");
    assert_eq!(
        response.headers()["cache-control"],
        "private, max-age=86400"
    );
    let bytes = text_bytes(response).await;
    assert!(bytes.starts_with(&[0xFF, 0xD8]));
    assert_eq!(jpeg_size(&bytes), (320, 240));

    // The start, and the keyframe before a time between two of them.
    for t in ["0", "23"] {
        let response = call(&app, Method::GET, &uri(t), Some(&owner), None).await;
        assert_eq!(response.status(), StatusCode::OK, "t={t}");
    }
    // Nothing kept on the server.
    assert_eq!(files(data.path()), before);

    // Past the end: no picture there.
    let response = call(&app, Method::GET, &uri("600"), Some(&owner), None).await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
    // Not a time.
    for t in ["-1", "abc", ""] {
        let response = call(&app, Method::GET, &uri(t), Some(&owner), None).await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST, "t={t}");
    }

    // Someone without this library, or not signed in, gets nothing.
    let (sam_id, sam) = create_user(&app, &owner, "sam", "user").await;
    let body = json!({ "library_ids": [] });
    let response = call(
        &app,
        Method::PUT,
        &format!("/api/v1/users/{sam_id}/libraries"),
        Some(&owner),
        Some(body),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let response = call(&app, Method::GET, &uri("12"), Some(&sam), None).await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
    let response = call(&app, Method::GET, &uri("12"), None, None).await;
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
}
