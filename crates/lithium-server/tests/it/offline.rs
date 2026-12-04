//! Keeping titles offline: manifests (rights, kept episodes, playlists) and their links.

use crate::common;

use axum::http::{Method, StatusCode};
use common::{call, create_user, json, setup_owner};
use lithium_server::build_router;
use serde_json::{Value, json};

#[tokio::test]
async fn manifests_list_what_the_device_may_keep() {
    let shows = tempfile::tempdir().unwrap();
    let season = shows.path().join("Cartoon/Season 1");
    std::fs::create_dir_all(&season).unwrap();
    for n in 1..=3 {
        std::fs::write(
            season.join(format!("Cartoon - S01E0{n}.mkv")),
            format!("episode {n}"),
        )
        .unwrap();
    }
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let library = common::create_library(&app, &owner, "shows", shows.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let show: i64 = sqlx::query_scalar("SELECT id FROM items WHERE kind = 'show'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let episodes: Vec<i64> =
        sqlx::query_scalar("SELECT id FROM items WHERE kind = 'episode' ORDER BY index_number")
            .fetch_all(&state.db)
            .await
            .unwrap();
    let manifest = |token: String, uri: String, body: Value| {
        let app = app.clone();
        async move { call(&app, Method::POST, &uri, Some(&token), Some(body)).await }
    };
    let show_uri = format!("/api/v1/offline/items/{show}");

    // Downloads off on the server: nothing to keep.
    let refused = manifest(owner.clone(), show_uri.clone(), json!({})).await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);
    call(
        &app,
        Method::PUT,
        "/api/v1/settings/server",
        Some(&owner),
        Some(json!({ "downloads": true })),
    )
    .await;

    // The whole show, in order, each with its snapshot and a link to its bytes (ranges too).
    let all = json(
        manifest(
            owner.clone(),
            show_uri.clone(),
            json!({ "quality": "original" }),
        )
        .await,
    )
    .await;
    let leaves = all["leaves"].as_array().unwrap();
    let ids: Vec<i64> = leaves.iter().map(|l| l["id"].as_i64().unwrap()).collect();
    assert_eq!(ids, episodes);
    assert!(leaves[0]["title"].as_str().is_some());
    assert_eq!(leaves[0]["size"], 9);
    assert!(
        leaves[0]["version"]
            .as_str()
            .unwrap()
            .ends_with("-original")
    );
    let url = leaves[1]["url"].as_str().unwrap();
    let response =
        crate::media_downloads::raw(&app, Method::GET, url, None, &[("range", "bytes=8-")]).await;
    assert_eq!(response.status(), StatusCode::PARTIAL_CONTENT);

    // The next unwatched episode only.
    let response = call(
        &app,
        Method::PUT,
        &format!("/api/v1/items/{}/watched", episodes[0]),
        Some(&owner),
        None,
    )
    .await;
    assert!(response.status().is_success());
    let next = json(manifest(owner.clone(), show_uri.clone(), json!({ "keep": 1 })).await).await;
    let ids: Vec<i64> = next["leaves"]
        .as_array()
        .unwrap()
        .iter()
        .map(|l| l["id"].as_i64().unwrap())
        .collect();
    assert_eq!(ids, [episodes[1]]);

    // A playlist: its titles, in its order.
    let created = json(
        call(
            &app,
            Method::POST,
            "/api/v1/playlists",
            Some(&owner),
            Some(json!({ "name": "Trip" })),
        )
        .await,
    )
    .await;
    let playlist = created["id"].as_i64().unwrap();
    call(
        &app,
        Method::POST,
        &format!("/api/v1/playlists/{playlist}/items"),
        Some(&owner),
        Some(json!({ "item_ids": [episodes[2], episodes[0]] })),
    )
    .await;
    let kept = json(
        manifest(
            owner.clone(),
            format!("/api/v1/offline/playlists/{playlist}"),
            json!({}),
        )
        .await,
    )
    .await;
    let ids: Vec<i64> = kept["leaves"]
        .as_array()
        .unwrap()
        .iter()
        .map(|l| l["id"].as_i64().unwrap())
        .collect();
    assert_eq!(ids, [episodes[2], episodes[0]]);

    // A person whose downloads are off: refused; the library's switch empties the manifest.
    let (sam_id, sam) = create_user(&app, &owner, "sam", "user").await;
    call(
        &app,
        Method::PATCH,
        &format!("/api/v1/users/{sam_id}"),
        Some(&owner),
        Some(json!({ "downloads": false })),
    )
    .await;
    assert_eq!(
        manifest(sam, show_uri.clone(), json!({})).await.status(),
        StatusCode::FORBIDDEN
    );
    sqlx::query("UPDATE libraries SET allow_downloads = 0")
        .execute(&state.db)
        .await
        .unwrap();
    let none = json(manifest(owner.clone(), show_uri, json!({})).await).await;
    assert_eq!(none["leaves"], json!([]));
}

#[tokio::test]
async fn a_device_that_cant_play_the_file_gets_a_copy_made_once() {
    let movies = tempfile::tempdir().unwrap();
    if !crate::transcode::sample_mkv(&movies.path().join("Heat (1995).mkv")) {
        eprintln!("ffmpeg missing: skipped");
        return;
    }
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    call(
        &app,
        Method::PUT,
        "/api/v1/settings/server",
        Some(&owner),
        Some(json!({ "downloads": true })),
    )
    .await;
    let library = common::create_library(&app, &owner, "movies", movies.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let movie: i64 = sqlx::query_scalar("SELECT id FROM items WHERE kind = 'movie'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    // A web view: MP4 with H.264 and AAC in stereo; the MKV's Dolby Digital 5.1 needs converting.
    let body = json!({ "capabilities": { "containers": ["mp4"], "video_codecs": ["h264"], "audio_codecs": ["aac"], "hls": true, "max_audio_channels": 2 } });
    let uri = format!("/api/v1/offline/items/{movie}");
    let mut leaf = Value::Null;
    for _ in 0..300 {
        let manifest =
            json(call(&app, Method::POST, &uri, Some(&owner), Some(body.clone())).await).await;
        leaf = manifest["leaves"][0].clone();
        assert!(leaf["failed"].is_null(), "{leaf}");
        if leaf["url"].is_string() {
            break;
        }
        assert!(leaf["preparing"].is_number(), "{leaf}");
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    let url = leaf["url"].as_str().expect("the copy is ready");
    let response = crate::media_downloads::raw(&app, Method::GET, url, None, &[]).await;
    assert_eq!(response.status(), StatusCode::OK);
    let disposition = response.headers()["content-disposition"]
        .to_str()
        .unwrap()
        .to_owned();
    assert!(disposition.contains("Heat (1995).mp4"), "{disposition}");
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    assert_eq!(&bytes[4..8], b"ftyp", "an MP4");
    assert_eq!(leaf["size"].as_u64().unwrap() as usize, bytes.len());

    // Asked again: the same copy, ready at once.
    let again = json(call(&app, Method::POST, &uri, Some(&owner), Some(body)).await).await;
    assert!(again["leaves"][0]["url"].is_string());

    // The Jobs page lists the copy that was made, and for whom.
    let activity =
        json(call(&app, Method::GET, "/api/v1/activity", Some(&owner), None).await).await;
    let run = activity["finished"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["name"] == "Preparing Heat for offline")
        .unwrap_or_else(|| panic!("{activity}"))
        .clone();
    assert_eq!(run["outcome"], "done");
    assert!(run["by"].is_string(), "{run}");
}

#[tokio::test]
async fn music_is_kept_as_its_original_file() {
    let music = tempfile::tempdir().unwrap();
    let album = music.path().join("Kings of Leon/Only by the Night");
    std::fs::create_dir_all(&album).unwrap();
    std::fs::write(album.join("04 - Sex on Fire.flac"), "flac bytes").unwrap();
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let library = common::create_library(&app, &owner, "music", music.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    call(
        &app,
        Method::PUT,
        "/api/v1/settings/server",
        Some(&owner),
        Some(json!({ "downloads": true })),
    )
    .await;
    let track: i64 = sqlx::query_scalar("SELECT id FROM items WHERE kind = 'track'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    // A device that says it can't play FLAC still gets the FLAC itself, never a conversion.
    let body = json!({ "capabilities": { "containers": ["mp4"], "video_codecs": ["h264"], "audio_codecs": ["aac"], "hls": true } });
    let uri = format!("/api/v1/offline/items/{track}");
    let manifest = json(call(&app, Method::POST, &uri, Some(&owner), Some(body)).await).await;
    let leaf = &manifest["leaves"][0];
    assert!(leaf["preparing"].is_null(), "{leaf}");
    assert_eq!(leaf["size"], 10);
    let url = leaf["url"].as_str().expect("the original's link");
    let response = crate::media_downloads::raw(&app, Method::GET, url, None, &[]).await;
    assert_eq!(response.status(), StatusCode::OK);
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    assert_eq!(&bytes[..], b"flac bytes");
}

/// A 2 s MKV: H.264, English AC3 5.1 (default), French AAC stereo, French SRT subtitles.
fn two_languages(path: &std::path::Path) -> bool {
    let srt = path.with_extension("srt");
    std::fs::write(&srt, "1\n00:00:00,000 --> 00:00:01,500\nBonjour\n").unwrap();
    let status = std::process::Command::new("ffmpeg")
        .args(["-v", "error", "-y"])
        .args([
            "-f",
            "lavfi",
            "-i",
            "testsrc=duration=2:size=320x240:rate=24",
        ])
        .args(["-f", "lavfi", "-i", "sine=frequency=440:duration=2"])
        .args(["-f", "lavfi", "-i", "sine=frequency=660:duration=2"])
        .arg("-i")
        .arg(&srt)
        .args(["-map", "0", "-map", "1", "-map", "2", "-map", "3"])
        .args([
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-pix_fmt",
            "yuv420p",
        ])
        .args([
            "-c:a:0", "ac3", "-ac:a:0", "6", "-c:a:1", "aac", "-c:s", "srt",
        ])
        .args([
            "-metadata:s:a:0",
            "language=eng",
            "-metadata:s:a:1",
            "language=fre",
        ])
        .args([
            "-metadata:s:s:0",
            "language=fre",
            "-disposition:a:0",
            "default",
            "-disposition:a:1",
            "0",
        ])
        .arg(path)
        .status();
    std::fs::remove_file(&srt).unwrap();
    matches!(status, Ok(s) if s.success())
}

#[tokio::test]
async fn a_video_keeps_the_languages_and_subtitles_chosen() {
    let movies = tempfile::tempdir().unwrap();
    if !two_languages(&movies.path().join("Amélie (2001).mkv")) {
        eprintln!("ffmpeg missing: skipped");
        return;
    }
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    call(
        &app,
        Method::PUT,
        "/api/v1/settings/server",
        Some(&owner),
        Some(json!({ "downloads": true })),
    )
    .await;
    let library = common::create_library(&app, &owner, "movies", movies.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let movie: i64 = sqlx::query_scalar("SELECT id FROM items WHERE kind = 'movie'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let caps = json!({ "containers": ["mp4"], "video_codecs": ["h264"], "audio_codecs": ["aac"], "hls": true, "max_audio_channels": 2 });

    // What can be chosen: both languages (English converted), French subtitles as text.
    let choices = json(
        call(
            &app,
            Method::POST,
            &format!("/api/v1/offline/items/{movie}/choices"),
            Some(&owner),
            Some(json!({ "capabilities": caps })),
        )
        .await,
    )
    .await;
    assert_eq!(choices["titles"], 1, "{choices}");
    let audio = choices["audio"].as_array().unwrap();
    let eng = audio
        .iter()
        .find(|a| a["language"] == "eng")
        .expect("English");
    assert_eq!(eng["converted"], true, "{choices}");
    assert_eq!(eng["default"], true, "{choices}");
    let fre = audio
        .iter()
        .find(|a| a["language"] == "fre")
        .expect("French");
    assert_eq!(fre["converted"], false, "{choices}");
    assert_eq!(
        choices["subtitles"],
        json!([{ "language": "fre", "forced": false, "image": false }])
    );

    // French first, then English; French subtitles.
    let body = json!({ "capabilities": caps, "audio_languages": ["fre", "eng"], "subtitles": "chosen", "subtitle_languages": ["fre"] });
    let uri = format!("/api/v1/offline/items/{movie}");
    let mut leaf = Value::Null;
    for _ in 0..300 {
        let manifest =
            json(call(&app, Method::POST, &uri, Some(&owner), Some(body.clone())).await).await;
        leaf = manifest["leaves"][0].clone();
        assert!(leaf["failed"].is_null(), "{leaf}");
        if leaf["url"].is_string() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    assert_eq!(
        leaf["audio_tracks"],
        json!([{ "language": "fre", "title": null }, { "language": "eng", "title": null }]),
        "{leaf}"
    );
    let subtitles = leaf["subtitles"].as_array().unwrap();
    assert_eq!(subtitles.len(), 1, "{leaf}");
    assert_eq!(subtitles[0]["language"], "fre");
    let vtt = crate::media_downloads::raw(
        &app,
        Method::GET,
        subtitles[0]["url"].as_str().unwrap(),
        None,
        &[],
    )
    .await;
    assert_eq!(vtt.status(), StatusCode::OK);
    let vtt = axum::body::to_bytes(vtt.into_body(), usize::MAX)
        .await
        .unwrap();
    let vtt = String::from_utf8_lossy(&vtt);
    assert!(
        vtt.starts_with("WEBVTT") && vtt.contains("Bonjour"),
        "{vtt}"
    );

    // The copy: the same picture, French copied (default), English converted to AAC stereo.
    let copy =
        crate::media_downloads::raw(&app, Method::GET, leaf["url"].as_str().unwrap(), None, &[])
            .await;
    let bytes = axum::body::to_bytes(copy.into_body(), usize::MAX)
        .await
        .unwrap();
    let file = movies.path().join("copy.mp4");
    std::fs::write(&file, &bytes).unwrap();
    let info = lithium_server::media::probe(&state.ffprobe, &file)
        .await
        .unwrap();
    assert_eq!(info.video[0].codec, "h264");
    let tracks: Vec<(Option<&str>, &str, Option<i64>, bool)> = info
        .audio
        .iter()
        .map(|a| {
            (
                a.language.as_deref(),
                a.codec.as_str(),
                a.channels,
                a.default,
            )
        })
        .collect();
    assert_eq!(
        tracks,
        [
            (Some("fre"), "aac", Some(1), true),
            (Some("eng"), "aac", Some(2), false)
        ]
    );

    // Another choice is another file on the device.
    let english = json(
        call(
            &app,
            Method::POST,
            &uri,
            Some(&owner),
            Some(json!({ "capabilities": caps, "audio_languages": ["eng"] })),
        )
        .await,
    )
    .await;
    assert_ne!(english["leaves"][0]["version"], leaf["version"]);
}

#[tokio::test]
async fn progress_made_offline_counts_when_it_happened() {
    let shows = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(shows.path().join("Cartoon/Season 1")).unwrap();
    std::fs::write(
        shows.path().join("Cartoon/Season 1/Cartoon - S01E01.mkv"),
        b"x",
    )
    .unwrap();
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let library = common::create_library(&app, &owner, "shows", shows.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let episode: i64 = sqlx::query_scalar("SELECT id FROM items WHERE kind = 'episode'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let uri = format!("/api/v1/items/{episode}/progress");
    let put = |body: Value| {
        let (app, owner, uri) = (app.clone(), owner.clone(), uri.clone());
        async move { call(&app, Method::PUT, &uri, Some(&owner), Some(body)).await }
    };

    // 40 minutes watched on a plane two days ago: a play then, and the resume position.
    let response = put(json!({ "position": 2400.0, "duration": 3600.0, "played_at": "2026-01-02T10:40:00Z", "played_seconds": 2400.0 })).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(json(response).await["position"], 2400.0);
    let play: (String, String, f64) =
        sqlx::query_as("SELECT started_at, updated_at, seconds FROM plays WHERE item_id = ?")
            .bind(episode)
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert_eq!(
        play,
        (
            "2026-01-02T10:00:00Z".into(),
            "2026-01-02T10:40:00Z".into(),
            2400.0
        )
    );

    // Watched further on another device since: an older offline report leaves the position.
    put(json!({ "position": 3000.0, "duration": 3600.0 })).await;
    let older = put(json!({ "position": 600.0, "duration": 3600.0, "played_at": "2026-01-01T09:00:00Z", "played_seconds": 600.0 })).await;
    assert_eq!(json(older).await["position"], 3000.0);

    // Not a date: refused. In the future: counted as now.
    let bad = put(json!({ "position": 1.0, "duration": 3600.0, "played_at": "soon" })).await;
    assert_eq!(bad.status(), StatusCode::BAD_REQUEST);
    put(json!({ "position": 1.0, "duration": 3600.0, "played_at": "2999-01-01T00:00:00Z", "played_seconds": 1.0 })).await;
    let future: i64 = sqlx::query_scalar("SELECT count(*) FROM plays WHERE updated_at > strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '+1 minute')")
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(future, 0);
}
