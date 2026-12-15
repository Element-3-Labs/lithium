use crate::common;

use std::process::Command;

use axum::http::{Method, StatusCode};
use common::{call, json, setup_owner, text_bytes};
use lithium_server::build_router;
use serde_json::{Value, json};

/// MKV: MPEG-2 video + Dolby Digital 5.1 + an SRT subtitle, 4 s: no browser plays it as it is.
fn sample(path: &std::path::Path) -> bool {
    let srt = path.with_extension("srt");
    std::fs::write(
        &srt,
        "1\n00:00:01,000 --> 00:00:03,000\nHello from Lithium\n",
    )
    .unwrap();
    let status = Command::new("ffmpeg")
        .args([
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "testsrc=duration=4:size=320x240:rate=24",
        ])
        .args(["-f", "lavfi", "-i", "sine=frequency=440:duration=4", "-i"])
        .arg(&srt)
        .args([
            "-map",
            "0:v",
            "-map",
            "1:a",
            "-map",
            "2:s",
            "-c:v",
            "mpeg2video",
        ])
        .args(["-c:a", "ac3", "-ac", "6", "-c:s", "srt", "-shortest"])
        .arg(path)
        .status();
    std::fs::remove_file(&srt).ok();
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

async fn get(app: &axum::Router, token: &str, uri: &str) -> Value {
    let response = call(app, Method::GET, uri, Some(token), None).await;
    assert_eq!(response.status(), StatusCode::OK, "{uri}");
    json(response).await
}

#[tokio::test]
async fn optimized_versions_play_instead_of_converting() {
    let media = tempfile::tempdir().unwrap();
    if !sample(&media.path().join("Test Pattern (2024).mkv")) {
        return;
    }
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;
    let body = json!({ "name": "Movies", "kind": "movies", "folders": [media.path()] });
    let library = json(
        call(
            &app,
            Method::POST,
            "/api/v1/libraries",
            Some(&token),
            Some(body),
        )
        .await,
    )
    .await;
    let library = library["id"].as_i64().unwrap();
    state.scanner.wait_idle(library).await;
    let items = get(&app, &token, &format!("/api/v1/libraries/{library}/items")).await;
    let item_id = items["items"][0]["id"].as_i64().unwrap();
    let item = get(&app, &token, &format!("/api/v1/items/{item_id}")).await;
    let file_id = item["files"][0]["id"].as_i64().unwrap();
    let chrome = json!({
        "containers": ["mp4", "webm"], "video_codecs": ["h264", "hevc"],
        "audio_codecs": ["aac", "opus"], "hls": true, "max_height": 2160, "max_audio_channels": 2
    });
    let play = || async {
        let response = call(
            &app,
            Method::POST,
            &format!("/api/v1/files/{file_id}/playback"),
            Some(&token),
            Some(json!({ "capabilities": chrome.clone() })),
        )
        .await;
        assert_eq!(response.status(), StatusCode::OK);
        json(response).await
    };

    // Asked for one title, made by the job.
    let queued = json(
        call(
            &app,
            Method::POST,
            "/api/v1/optimized",
            Some(&token),
            Some(json!({ "item_id": item_id, "target": "phone" })),
        )
        .await,
    )
    .await;
    assert_eq!(queued["queued"], 1);
    lithium_server::optimized::pass(&state).await.unwrap();
    let list = get(&app, &token, "/api/v1/optimized").await;
    let phone = &list["versions"][0];
    assert_eq!(phone["status"], "ready", "{list}");
    assert_eq!(phone["title"], "Test Pattern");
    assert!(phone["size"].as_i64().unwrap() > 0);
    assert_eq!(list["libraries"][0]["optimize"], Value::Null);

    // A library kept optimized for TVs gets its versions on its own.
    let response = call(
        &app,
        Method::PUT,
        &format!("/api/v1/optimized/libraries/{library}"),
        Some(&token),
        Some(json!({ "optimize": "tv" })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    lithium_server::optimized::pass(&state).await.unwrap();
    let list = get(&app, &token, "/api/v1/optimized").await;
    assert_eq!(list["versions"].as_array().unwrap().len(), 2, "{list}");
    assert!(
        list["versions"]
            .as_array()
            .unwrap()
            .iter()
            .all(|v| v["status"] == "ready"),
        "{list}"
    );

    // A removed version isn't made again, even in a library kept optimized.
    let removed = list["versions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["target"] == "tv")
        .unwrap();
    let response = call(
        &app,
        Method::DELETE,
        &format!("/api/v1/optimized/{}", removed["id"]),
        Some(&token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    lithium_server::optimized::pass(&state).await.unwrap();
    let list = get(&app, &token, "/api/v1/optimized").await;
    assert_eq!(list["versions"].as_array().unwrap().len(), 1, "{list}");
    assert_eq!(list["versions"][0]["target"], "phone");

    // Playback takes the phone version instead of converting the MPEG-2 file.
    let session = play().await;
    assert_ne!(session["method"], "transcode", "{session}");
    assert!(
        session["reasons"]
            .to_string()
            .contains("optimized version for phones"),
        "{session}"
    );
    let response = call(
        &app,
        Method::GET,
        session["url"].as_str().unwrap(),
        None,
        None,
    )
    .await;
    assert!(response.status().is_success());
    assert!(!text_bytes(response).await.is_empty());
    // Subtitles still come from the library file, and the audio track named is the file's.
    let audio = session["audio_stream"].as_i64().unwrap();
    assert!(
        session["audio_tracks"]
            .as_array()
            .unwrap()
            .iter()
            .any(|t| t["index"] == audio),
        "{session}"
    );
    let track = session["subtitle_tracks"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| !t["external"].as_bool().unwrap())
        .unwrap();
    let response = call(
        &app,
        Method::GET,
        track["url"].as_str().unwrap(),
        None,
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    assert!(
        String::from_utf8(text_bytes(response).await)
            .unwrap()
            .contains("Hello from Lithium")
    );
}
