use crate::common;

use axum::http::Method;
use common::{call, create_library, json, setup_owner};
use lithium_server::build_router;
use serde_json::json;

/// An episode at `path`: pink noise segments (the same seed, the same sound) over a test picture.
fn episode(path: &std::path::Path, parts: &[(u32, u32)]) -> bool {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mut command = std::process::Command::new("ffmpeg");
    command.args(["-v", "error", "-y"]);
    let total: u32 = parts.iter().map(|(_, seconds)| seconds).sum();
    for (seed, seconds) in parts {
        command.args([
            "-f",
            "lavfi",
            "-i",
            &format!("anoisesrc=d={seconds}:c=pink:seed={seed}:a=0.5"),
        ]);
    }
    command.args([
        "-f",
        "lavfi",
        "-i",
        &format!("testsrc=d={total}:s=64x48:r=5"),
    ]);
    let inputs: String = (0..parts.len()).map(|n| format!("[{n}:a]")).collect();
    command
        .args([
            "-filter_complex",
            &format!("{inputs}concat=n={}:v=0:a=1[a]", parts.len()),
        ])
        .args(["-map", &format!("{}:v", parts.len()), "-map", "[a]"])
        .args([
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            // Lossless: an AAC encoder may store noise as "noise here", which shares nothing.
            "-c:a",
            "flac",
            "-shortest",
        ])
        .arg(path);
    command.status().is_ok_and(|s| s.success())
}

#[tokio::test]
async fn a_seasons_shared_intro_and_credits_are_found_and_given_to_players() {
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let media = tempfile::tempdir().unwrap();
    let season = media.path().join("Noise Show/Season 01");
    // Seed 7: the intro (25 s); seed 8: the credits (25 s); the rest differs.
    let made = episode(
        &season.join("Noise Show - S01E01.mkv"),
        &[(11, 20), (7, 25), (12, 70), (8, 25)],
    ) && episode(
        &season.join("Noise Show - S01E02.mkv"),
        &[(21, 10), (7, 25), (22, 85), (8, 25)],
    ) && episode(
        &season.join("Noise Show - S01E03.mkv"),
        &[(7, 25), (32, 90), (8, 25)],
    );
    if !made {
        eprintln!("ffmpeg missing: skipped");
        return;
    }
    let library = create_library(&app, &owner, "shows", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    lithium_server::markers::pass(&state).await.unwrap();

    let file_of = |n: i64| {
        let db = state.db.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "SELECT f.id FROM media_files f JOIN items i ON i.id = f.item_id WHERE i.kind = 'episode' AND i.index_number = ?",
            )
            .bind(n)
            .fetch_one(&db)
            .await
            .unwrap()
        }
    };
    let near = |value: &serde_json::Value, expected: f64| {
        value.as_f64().is_some_and(|v| (v - expected).abs() < 1.0)
    };
    for (n, intro, credits) in [(1, 20.0, 115.0), (2, 10.0, 120.0), (3, 0.0, 115.0)] {
        let file = file_of(n).await;
        let session = json(
            call(
                &app,
                Method::POST,
                &format!("/api/v1/files/{file}/playback"),
                Some(&owner),
                Some(json!({ "capabilities": crate::transcode::chrome() })),
            )
            .await,
        )
        .await;
        let markers = &session["markers"];
        assert!(
            near(&markers["intro"]["start"], intro),
            "episode {n}: {markers}"
        );
        assert!(
            near(&markers["intro"]["end"], intro + 25.0),
            "episode {n}: {markers}"
        );
        assert!(
            near(&markers["credits"]["start"], credits),
            "episode {n}: {markers}"
        );
    }
}
