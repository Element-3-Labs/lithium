use crate::common;

use axum::http::Method;
use common::{call, create_library, json, setup_owner};
use lithium_server::build_router;
use lithium_server::media::{AudioStream, MediaInfo};
use lithium_server::playback::decide::{Capabilities, Method as Play, PlaybackRequest, decide};

/// A 4-second tone at `volume`, tagged as a song of `album`.
fn tone(path: &std::path::Path, title: &str, album: &str, volume: &str) -> bool {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::process::Command::new("ffmpeg")
        .args([
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:duration=4",
        ])
        .args(["-af", &format!("volume={volume}")])
        .args([
            "-metadata",
            "artist=Dee",
            "-metadata",
            &format!("album={album}"),
        ])
        .args(["-metadata", &format!("title={title}")])
        .arg(path)
        .status()
        .is_ok_and(|s| s.success())
}

#[tokio::test]
async fn songs_are_measured_and_given_the_gain_that_levels_them() {
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let media = tempfile::tempdir().unwrap();
    let album = media.path().join("Dee/Even");
    if !(tone(&album.join("01 - Quiet.flac"), "Quiet", "Even", "-12dB")
        && tone(&album.join("02 - Loud.flac"), "Loud", "Even", "15dB"))
    {
        eprintln!("ffmpeg missing: skipped");
        return;
    }
    let library = create_library(&app, &owner, "music", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    lithium_server::loudness::pass(&state).await.unwrap();

    let song = |title: &'static str| {
        let (app, owner, db) = (app.clone(), owner.clone(), state.db.clone());
        async move {
            let id: i64 =
                sqlx::query_scalar("SELECT id FROM items WHERE kind = 'track' AND title = ?")
                    .bind(title)
                    .fetch_one(&db)
                    .await
                    .unwrap();
            let uri = format!("/api/v1/items/{id}");
            json(call(&app, Method::GET, &uri, Some(&owner), None).await).await
        }
    };
    let (quiet, loud) = (song("Quiet").await, song("Loud").await);
    let gain = |song: &serde_json::Value, key: &str| {
        song[key]
            .as_f64()
            .unwrap_or_else(|| panic!("{key}: {song}"))
    };
    // lavfi's sine peaks at −18 dBFS: the loud one (−3 dBFS, about −7 LUFS) comes down ~11 dB.
    assert!(gain(&loud, "track_gain") < -10.0, "{loud}");
    // The quiet one (about −35 LUFS) goes up, at most 20 dB.
    let up = gain(&quiet, "track_gain");
    assert!(up > 10.0 && up <= 20.0, "{quiet}");
    // One album gain for both: its loudest song decides its peak, so the album is brought down.
    assert_eq!(gain(&quiet, "album_gain"), gain(&loud, "album_gain"));
    assert!(gain(&quiet, "album_gain") < 0.0, "{quiet}");

    // Measured once: a second pass has nothing left.
    let measured: i64 =
        sqlx::query_scalar("SELECT count(*) FROM media_files WHERE loudness IS NOT NULL")
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert_eq!(measured, 2);
    lithium_server::loudness::pass(&state).await.unwrap();
}

#[tokio::test]
async fn leveling_defaults_to_auto() {
    let (state, _data) = common::state().await;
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
    assert_eq!(json(get().await).await["leveling"], "auto");
    let mut mine = json(get().await).await;
    mine["leveling"] = "track".into();
    call(
        &app,
        Method::PUT,
        "/api/v1/me/equalizer",
        Some(&owner),
        Some(mine),
    )
    .await;
    assert_eq!(json(get().await).await["leveling"], "track");
}

fn flac() -> MediaInfo {
    MediaInfo {
        container: "flac".into(),
        duration: Some(200.0),
        bitrate: Some(900_000),
        video: vec![],
        audio: vec![AudioStream {
            index: 0,
            codec: "flac".into(),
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

#[test]
fn a_gain_the_app_cant_apply_is_converted_in() {
    let capabilities = Capabilities {
        containers: vec!["flac".into(), "mp4".into()],
        audio_codecs: vec!["flac".into(), "aac".into()],
        hls: true,
        ..Capabilities::default()
    };
    let request = |gain_db| PlaybackRequest {
        capabilities: capabilities.clone(),
        gain_db,
        ..PlaybackRequest::default()
    };
    // No gain, or none to apply: the file as it is.
    for gain in [None, Some(0.0)] {
        assert_eq!(
            decide(&flac(), &request(gain)).unwrap().method,
            Play::Direct
        );
    }
    let d = decide(&flac(), &request(Some(-6.5))).unwrap();
    assert_ne!(d.method, Play::Direct);
    let curve = d.equalizer.expect("the gain as a flat curve");
    assert_eq!((curve.preamp, curve.bands), (-6.5, [0.0; 10]));
    assert!(
        d.reasons.iter().any(|r| r.contains("level its volume")),
        "{:?}",
        d.reasons
    );
}
