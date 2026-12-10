use crate::common;

use std::path::Path;
use std::process::Command;

use axum::http::{Method, StatusCode};
use common::{call, json, setup_owner};
use lithium_server::build_router;
use lithium_server::media::{AudioStream, MediaInfo};
use lithium_server::playback::command::{equalizer_filters, hls_args};
use lithium_server::playback::decide::{
    AudioPlan, Capabilities, Curve, Method as Play, PlaybackRequest, decide,
};
use lithium_server::playback::encoders::Encoders;
use serde_json::json;

#[tokio::test]
async fn a_persons_equalizer_is_kept_and_checked() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let get = || {
        call(
            &app,
            Method::GET,
            "/api/v1/me/equalizer",
            Some(&owner),
            None,
        )
    };
    let put = |body| {
        call(
            &app,
            Method::PUT,
            "/api/v1/me/equalizer",
            Some(&owner),
            Some(body),
        )
    };

    // Off until set.
    let first = json(get().await).await;
    assert_eq!(first["enabled"], false);
    assert_eq!(first["preset"], "flat");
    assert_eq!(first["genre_presets"], false);

    let mine = json!({
        "enabled": true, "preset": "rock", "bands": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], "preamp": 0,
        "custom": [{ "id": "night", "name": " Night ", "bands": [-3, -2, 0, 0, 0, 0, 0, 0, -2, -4], "preamp": -1 }],
        "styles": [{ "genre": "Hard Rock", "preset": "bass-boost" }, { "genre": " jazz ", "preset": "night" }],
        "genre_presets": true,
    });
    assert_eq!(put(mine).await.status(), StatusCode::OK);
    let kept = json(get().await).await;
    assert_eq!(kept["preset"], "rock");
    assert_eq!(kept["genre_presets"], true);
    assert_eq!(kept["custom"][0]["name"], "Night", "trimmed");
    assert_eq!(
        kept["styles"][1],
        json!({ "genre": "jazz", "preset": "night" })
    );

    for bad in [
        json!({ "enabled": true, "preset": "rock", "bands": [13, 0, 0, 0, 0, 0, 0, 0, 0, 0], "preamp": 0 }),
        json!({ "enabled": true, "preset": "nope", "bands": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], "preamp": 0 }),
        json!({ "enabled": true, "preset": "flat", "bands": [0, 0, 0], "preamp": 0 }),
        json!({ "enabled": true, "preset": "flat", "bands": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], "preamp": 0,
                "styles": [{ "genre": "", "preset": "rock" }] }),
    ] {
        // Out of range: 400; not the right shape: 422.
        let status = put(bad.clone()).await.status();
        assert!(
            matches!(
                status,
                StatusCode::BAD_REQUEST | StatusCode::UNPROCESSABLE_ENTITY
            ),
            "{bad}: {status}"
        );
    }
    assert_eq!(
        json(get().await).await["preset"],
        "rock",
        "a refused one changes nothing"
    );

    // Saved before the option existed: off.
    let old = json!({ "enabled": true, "preset": "rock", "bands": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], "preamp": 0 });
    assert_eq!(put(old).await.status(), StatusCode::OK);
    assert_eq!(json(get().await).await["genre_presets"], false);
}

/// The Rock preset (the clients' `PRESETS`).
fn rock() -> Curve {
    Curve {
        bands: [5.0, 4.0, 3.0, 1.0, -1.0, -1.0, 1.0, 3.0, 4.0, 5.0],
        preamp: -4.0,
    }
}

/// The Apple TV's music player (core's `APPLE_MUSIC`): FLAC files play, FLAC inside HLS is silent.
fn apple_music() -> Capabilities {
    Capabilities {
        containers: ["mp4", "m4v", "mov", "mp3", "m4a", "flac"]
            .map(String::from)
            .to_vec(),
        video_codecs: ["h264", "hevc"].map(String::from).to_vec(),
        audio_codecs: ["aac", "ac3", "eac3", "alac", "mp3", "flac"]
            .map(String::from)
            .to_vec(),
        hls: true,
        hdr: true,
        max_height: Some(2160),
        max_audio_channels: Some(8),
        hls_flac_silent: true,
    }
}

fn song(container: &str, codec: &str) -> MediaInfo {
    MediaInfo {
        container: container.into(),
        duration: Some(200.0),
        bitrate: Some(900_000),
        video: vec![],
        audio: vec![AudioStream {
            index: 0,
            codec: codec.into(),
            profile: None,
            channels: Some(2),
            sample_rate: Some(44_100),
            language: None,
            title: None,
            default: true,
        }],
        subtitles: vec![],
    }
}

fn with(capabilities: Capabilities, equalizer: Option<Curve>) -> PlaybackRequest {
    PlaybackRequest {
        capabilities,
        equalizer,
        ..PlaybackRequest::default()
    }
}

#[test]
fn a_curve_that_changes_the_sound_converts_the_song() {
    let flac = song("flac", "flac");
    // No curve, or a flat one: the original file.
    for equalizer in [
        None,
        Some(Curve {
            bands: [0.0; 10],
            preamp: 0.0,
        }),
    ] {
        let d = decide(&flac, &with(apple_music(), equalizer)).unwrap();
        assert_eq!(d.method, Play::Direct);
        assert_eq!(d.equalizer, None);
    }
    // Rock on Apple TV: converted to AAC in HLS (FLAC there plays silent), the curve kept.
    let d = decide(&flac, &with(apple_music(), Some(rock()))).unwrap();
    assert_eq!(d.method, Play::Remux);
    assert!(!d.progressive);
    assert!(
        matches!(d.audio, Some((0, AudioPlan::Aac { channels: 2, .. }))),
        "{:?}",
        d.audio
    );
    assert_eq!(d.equalizer, Some(rock()));
    assert!(
        d.reasons.iter().any(|r| r.contains("equalizer")),
        "{:?}",
        d.reasons
    );
    // An MP3 the player takes as it is isn't copied either: the curve needs it decoded.
    let mp3 = decide(&song("mp3", "mp3"), &with(apple_music(), Some(rock()))).unwrap();
    assert!(matches!(mp3.audio, Some((0, AudioPlan::Aac { .. }))));
    // A device that takes FLAC in HLS keeps it lossless.
    let chrome = Capabilities {
        hls_flac_silent: false,
        ..apple_music()
    };
    let d = decide(&flac, &with(chrome, Some(rock()))).unwrap();
    assert!(matches!(
        d.audio,
        Some((0, AudioPlan::Flac { channels: 2 }))
    ));
}

#[test]
fn ffmpeg_applies_the_curve_as_web_audio_does() {
    assert_eq!(
        equalizer_filters(&rock()),
        [
            "volume=-4dB",
            "lowshelf=f=31:t=s:w=1:g=5",
            "equalizer=f=62:t=q:w=1.41:g=4",
            "equalizer=f=125:t=q:w=1.41:g=3",
            "equalizer=f=250:t=q:w=1.41:g=1",
            "equalizer=f=500:t=q:w=1.41:g=-1",
            "equalizer=f=1000:t=q:w=1.41:g=-1",
            "equalizer=f=2000:t=q:w=1.41:g=1",
            "equalizer=f=4000:t=q:w=1.41:g=3",
            "equalizer=f=8000:t=q:w=1.41:g=4",
            "highshelf=f=16000:t=s:w=1:g=5",
        ]
    );
    // Bands at 0 dB, and no preamp, add nothing.
    let bass = Curve {
        bands: [7.0, 6.5, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
        preamp: 0.0,
    };
    assert_eq!(
        equalizer_filters(&bass),
        [
            "lowshelf=f=31:t=s:w=1:g=7",
            "equalizer=f=62:t=q:w=1.41:g=6.5"
        ]
    );

    let decision = decide(&song("flac", "flac"), &with(apple_music(), Some(rock()))).unwrap();
    let encoders = Encoders {
        h264: "libx264".into(),
        hevc: None,
        tonemap: None,
        text_subtitles: false,
    };
    let args = |start| {
        hls_args(
            Path::new("in.flac"),
            start,
            &decision,
            &encoders,
            Path::new("out"),
        )
    };
    let filter = |args: &[String]| {
        let at = args
            .iter()
            .position(|a| a == "-filter:a:0")
            .expect("an audio filter");
        args[at + 1].clone()
    };
    // From the start the audio begins at zero, then goes through the curve; after a seek, only the curve.
    let from_start = args(0.0);
    assert_eq!(
        filter(&from_start),
        format!(
            "aresample=async=1:first_pts=0,{}",
            equalizer_filters(&rock()).join(",")
        )
    );
    assert_eq!(filter(&args(30.0)), equalizer_filters(&rock()).join(","));
    let codec = from_start.iter().position(|a| a == "-c:a:0").unwrap();
    assert_eq!(from_start[codec + 1], "aac");

    // FFmpeg takes the chain (when it's installed).
    let ran = Command::new("ffmpeg")
        .args([
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:duration=1",
        ])
        .args([
            "-af",
            &equalizer_filters(&rock()).join(","),
            "-f",
            "null",
            "-",
        ])
        .status();
    match ran {
        Ok(status) => assert!(status.success(), "FFmpeg refused the curve's filters"),
        Err(_) => eprintln!("ffmpeg not found; the chain isn't run"),
    }
}

#[tokio::test]
async fn a_playback_request_s_curve_is_checked() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let play = |equalizer| {
        let body = json!({ "capabilities": { "hls": true }, "equalizer": equalizer });
        call(
            &app,
            Method::POST,
            "/api/v1/files/999/playback",
            Some(&owner),
            Some(body),
        )
    };
    // Checked before the file is looked for: out of range is refused, a good curve finds no file.
    let loud = json!({ "bands": [20, 0, 0, 0, 0, 0, 0, 0, 0, 0], "preamp": 0 });
    assert_eq!(play(loud).await.status(), StatusCode::BAD_REQUEST);
    let quiet = json!({ "bands": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], "preamp": -13 });
    assert_eq!(play(quiet).await.status(), StatusCode::BAD_REQUEST);
    let short = json!({ "bands": [1, 2, 3], "preamp": 0 });
    assert!(play(short).await.status().is_client_error());
    let good = json!({ "bands": [5, 4, 3, 1, -1, -1, 1, 3, 4, 5], "preamp": -4 });
    assert_eq!(play(good).await.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn a_song_plays_through_the_curve_sent_with_it() {
    let media = tempfile::tempdir().unwrap();
    let album = media.path().join("Artist/Album (2020)");
    std::fs::create_dir_all(&album).unwrap();
    let made = Command::new("ffmpeg")
        .args([
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:duration=3",
        ])
        .args([
            "-metadata",
            "artist=Artist",
            "-metadata",
            "album=Album",
            "-metadata",
            "title=Song",
        ])
        .arg(album.join("01 - Song.flac"))
        .status()
        .is_ok_and(|s| s.success());
    if !made {
        eprintln!("ffmpeg missing: skipped");
        return;
    }
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;
    let library = common::create_library(&app, &token, "music", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let file: i64 = sqlx::query_scalar("SELECT id FROM media_files WHERE path LIKE '%.flac'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let uri = format!("/api/v1/files/{file}/playback");
    let caps = json!({
        "containers": ["mp4", "m4a", "flac"], "audio_codecs": ["aac", "alac", "flac"],
        "hls": true, "max_audio_channels": 2, "hls_flac_silent": true
    });
    let play = |equalizer| {
        let body = json!({ "capabilities": caps, "equalizer": equalizer });
        call(&app, Method::POST, &uri, Some(&token), Some(body))
    };
    let flat = json!({ "bands": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], "preamp": 0 });
    let plain = json(play(flat).await).await;
    assert_eq!(plain["method"], "direct", "{plain}");
    let rock = json!({ "bands": [5, 4, 3, 1, -1, -1, 1, 3, 4, 5], "preamp": -4 });
    let session = json(play(rock).await).await;
    assert_eq!(session["method"], "remux", "{session}");
    assert!(session["url"].as_str().unwrap().ends_with("index.m3u8"));
    assert!(
        session["reasons"].to_string().contains("equalizer"),
        "{session}"
    );
}
