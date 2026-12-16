//! Jobs an admin turns off: they stop where they are, keep what they made, and go on once on.
use crate::common;

use std::path::Path;
use std::process::Command;
use std::time::Duration;

use axum::http::{Method, StatusCode};
use common::{call, create_library, json, setup_owner};
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};

async fn switch(app: &axum::Router, token: &str, id: &str, enabled: bool) -> StatusCode {
    let body = json!({ "id": id, "enabled": enabled });
    call(
        app,
        Method::PUT,
        "/api/v1/settings/jobs",
        Some(token),
        Some(body),
    )
    .await
    .status()
}

async fn count(state: &AppState, sql: &'static str) -> i64 {
    sqlx::query_scalar(sql).fetch_one(&state.db).await.unwrap()
}

/// Waits until `sql` counts `wanted`.
async fn until(state: &AppState, sql: &'static str, wanted: i64) {
    for _ in 0..600 {
        if count(state, sql).await == wanted {
            return;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("never {wanted}: {sql}");
}

fn ffmpeg(args: &[&str], out: &Path) -> bool {
    std::fs::create_dir_all(out.parent().unwrap()).unwrap();
    Command::new("ffmpeg")
        .args(["-v", "error", "-y"])
        .args(args)
        .arg(out)
        .status()
        .is_ok_and(|s| s.success())
}

#[tokio::test]
async fn jobs_turned_off_do_nothing_until_turned_on_again() {
    let (state, data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let media = tempfile::tempdir().unwrap();
    if !ffmpeg(
        &["-f", "lavfi", "-i", "sine=duration=2"],
        &media.path().join("Dee/Even/01 - Song.flac"),
    ) {
        eprintln!("ffmpeg missing: skipped");
        return;
    }

    // All on by default; only those that can be done without are offered.
    let list = || async {
        let answer = call(
            &app,
            Method::GET,
            "/api/v1/settings/jobs",
            Some(&owner),
            None,
        )
        .await;
        json(answer).await
    };
    let all = list().await;
    let ids: Vec<&str> = all
        .as_array()
        .unwrap()
        .iter()
        .map(|j| j["id"].as_str().unwrap())
        .collect();
    assert_eq!(
        ids,
        ["sonic", "markers", "loudness", "analysis", "optimize"]
    );
    assert!(
        all.as_array().unwrap().iter().all(|j| j["enabled"] == true),
        "{all}"
    );
    assert_eq!(
        switch(&app, &owner, "matching", false).await,
        StatusCode::BAD_REQUEST
    );

    for id in ["loudness", "analysis"] {
        assert_eq!(switch(&app, &owner, id, false).await, StatusCode::OK);
    }
    lithium_server::loudness::spawn(state.clone());
    lithium_server::analysis::spawn(state.clone());
    let library = create_library(&app, &owner, "music", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    tokio::time::sleep(Duration::from_millis(700)).await;
    const MEASURED: &str = "SELECT count(*) FROM media_files WHERE loudness IS NOT NULL";
    const READ: &str = "SELECT count(*) FROM media_files WHERE probe IS NOT NULL";
    assert_eq!(
        (count(&state, MEASURED).await, count(&state, READ).await),
        (0, 0)
    );

    // A restart keeps the choice.
    let again = AppState::open_with(data.path(), common::offline_providers())
        .await
        .unwrap();
    let off: Vec<String> = again
        .jobs
        .switches()
        .into_iter()
        .filter(|j| !j.enabled)
        .map(|j| j.id)
        .collect();
    assert_eq!(off, ["loudness", "analysis"]);

    // On again, each does what it had left, without the other.
    switch(&app, &owner, "loudness", true).await;
    until(&state, MEASURED, 1).await;
    assert_eq!(count(&state, READ).await, 0);
    switch(&app, &owner, "analysis", true).await;
    until(&state, READ, 1).await;
    // Off keeps what was made.
    switch(&app, &owner, "loudness", false).await;
    assert_eq!(count(&state, MEASURED).await, 1);
}

#[tokio::test]
async fn a_conversion_turned_off_midway_is_made_again_later() {
    let (state, data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let media = tempfile::tempdir().unwrap();
    let film = media.path().join("Long (2024)/Long (2024).mkv");
    if !ffmpeg(
        &[
            "-f",
            "lavfi",
            "-i",
            "testsrc2=duration=90:size=1920x1080:rate=24",
            "-c:v",
            "mpeg2video",
            "-b:v",
            "8M",
        ],
        &film,
    ) {
        eprintln!("ffmpeg missing: skipped");
        return;
    }
    let library = create_library(&app, &owner, "movies", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let item = count(&state, "SELECT id FROM items WHERE kind = 'movie'").await;
    lithium_server::optimized::spawn(state.clone());
    let asked = call(
        &app,
        Method::POST,
        "/api/v1/optimized",
        Some(&owner),
        Some(json!({ "item_id": item, "target": "phone" })),
    )
    .await;
    assert_eq!(asked.status(), StatusCode::OK);
    const MAKING: &str = "SELECT count(*) FROM optimized_versions WHERE status = 'making'";
    const WAITING: &str = "SELECT count(*) FROM optimized_versions WHERE status = 'waiting'";
    until(&state, MAKING, 1).await;

    // Even paused: it leaves the running jobs, and waits with nothing half made.
    state.jobs.pause("optimize", true);
    assert_eq!(
        switch(&app, &owner, "optimize", false).await,
        StatusCode::OK
    );
    until(&state, WAITING, 1).await;
    let running: Vec<Value> = state
        .jobs
        .list()
        .jobs
        .into_iter()
        .filter(|j| j.id == "optimize")
        .map(|j| json!(j.state))
        .collect();
    assert!(running.is_empty(), "{running:?}");
    let parts = |dir: &Path| {
        std::fs::read_dir(dir)
            .into_iter()
            .flatten()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().ends_with(".part.mp4"))
            .count()
    };
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(parts(&data.path().join("optimized")), 0);

    switch(&app, &owner, "optimize", true).await;
    until(&state, MAKING, 1).await;
    switch(&app, &owner, "optimize", false).await;
    until(&state, WAITING, 1).await;
}
