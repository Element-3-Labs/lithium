use crate::common;

use std::path::Path;
use std::process::Command;
use std::time::Duration;

use axum::Router;
use axum::http::{Method, StatusCode};
use common::{call, json, setup_owner, text_bytes};
use lithium_server::config::HardwareAcceleration;
use lithium_server::playback::session::Transcoder;
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};
use tempfile::TempDir;

/// MKV: H.264 320x240 + Dolby Digital 5.1 + an SRT subtitle, 6 s. `false` without ffmpeg.
pub(crate) fn sample_mkv(path: &Path) -> bool {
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
            "testsrc=duration=6:size=320x240:rate=24",
        ])
        .args(["-f", "lavfi", "-i", "sine=frequency=440:duration=6"])
        .arg("-i")
        .arg(&srt)
        .args([
            "-map",
            "0:v",
            "-map",
            "1:a",
            "-map",
            "2:s",
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-pix_fmt",
            "yuv420p",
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

/// Chrome on a Mac: no Dolby, FLAC yes, HLS through MSE.
pub(crate) fn chrome() -> Value {
    json!({
        "containers": ["mp4", "webm", "mp3", "flac"],
        "video_codecs": ["h264", "hevc", "vp9", "av1"],
        "audio_codecs": ["aac", "flac", "opus", "mp3"],
        "hls": true, "hdr": true, "max_height": 2160, "max_audio_channels": 6
    })
}

struct Fixture {
    app: Router,
    state: AppState,
    token: String,
    file_id: i64,
    _media: TempDir,
    _data: TempDir,
}

async fn fixture(transcoder: Option<(usize, Duration)>) -> Option<Fixture> {
    fixture_with("ffmpeg".as_ref(), transcoder).await
}

/// `fixture`, converting with the program `ffmpeg` (with `transcoder`'s limits, else the defaults).
async fn fixture_with(ffmpeg: &Path, transcoder: Option<(usize, Duration)>) -> Option<Fixture> {
    let media = tempfile::tempdir().unwrap();
    if !sample_mkv(&media.path().join("Test Pattern (2024).mkv")) {
        return None;
    }
    let (mut state, data) = common::state().await;
    if transcoder.is_some() || ffmpeg != Path::new("ffmpeg") {
        let (max, idle) = transcoder.unwrap_or((4, Duration::from_secs(60)));
        state.transcoder = Transcoder::new(
            ffmpeg.into(),
            data.path().join("transcode"),
            HardwareAcceleration::None,
            max,
            idle,
        );
    }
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
    state
        .scanner
        .wait_idle(library["id"].as_i64().unwrap())
        .await;
    let items = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/libraries/{}/items", library["id"]),
            Some(&token),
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
            Some(&token),
            None,
        )
        .await,
    )
    .await;
    let file_id = item["files"][0]["id"].as_i64().unwrap();
    Some(Fixture {
        app,
        state,
        token,
        file_id,
        _media: media,
        _data: data,
    })
}

impl Fixture {
    async fn play(&self, request: Value) -> (StatusCode, Value) {
        let uri = format!("/api/v1/files/{}/playback", self.file_id);
        let response = call(
            &self.app,
            Method::POST,
            &uri,
            Some(&self.token),
            Some(request),
        )
        .await;
        (response.status(), json(response).await)
    }

    /// Public GET (no token: the session id authorizes).
    async fn get(&self, uri: &str) -> (StatusCode, Vec<u8>) {
        let response = call(&self.app, Method::GET, uri, None, None).await;
        (response.status(), text_bytes(response).await)
    }

    /// ffprobe over init segment + first media segment of a session.
    async fn probe_first_segment(&self, session: &Value) -> Value {
        let base = format!(
            "/api/v1/playback/{}",
            session["session_id"].as_str().unwrap()
        );
        let (status, master) = self.get(&format!("{base}/master.m3u8")).await;
        assert_eq!(
            status,
            StatusCode::OK,
            "{}",
            String::from_utf8_lossy(&master)
        );
        let (_, index) = self.get(&format!("{base}/index.m3u8")).await;
        let index = String::from_utf8(index).unwrap();
        assert!(index.contains("#EXT-X-START:TIME-OFFSET=0"), "{index}");
        let segment = index
            .lines()
            .find(|l| l.ends_with(".m4s"))
            .expect("a segment")
            .to_owned();
        let (_, mut bytes) = self.get(&format!("{base}/init.mp4")).await;
        bytes.extend(self.get(&format!("{base}/{segment}")).await.1);
        let file = tempfile::NamedTempFile::new().unwrap();
        std::fs::write(file.path(), &bytes).unwrap();
        let out = Command::new("ffprobe")
            .args(["-v", "error", "-print_format", "json", "-show_streams"])
            .arg(file.path())
            .output()
            .unwrap();
        serde_json::from_slice(&out.stdout).unwrap()
    }
}

fn codec(probe: &Value, kind: &str) -> String {
    probe["streams"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["codec_type"] == kind)
        .map(|s| s["codec_name"].as_str().unwrap().to_owned())
        .unwrap_or_default()
}

#[tokio::test]
async fn dolby_audio_is_repackaged_as_lossless_flac() {
    let Some(f) = fixture(None).await else { return };
    let (status, session) = f.play(json!({ "capabilities": chrome() })).await;
    assert_eq!(status, StatusCode::OK, "{session}");
    assert_eq!(session["method"], "remux");
    assert!(session["url"].as_str().unwrap().ends_with("/index.m3u8"));
    assert!(
        session["reasons"]
            .to_string()
            .contains("Dolby Digital 5.1 converted to FLAC 5.1 (lossless)"),
        "{session}"
    );
    assert_eq!(session["audio_tracks"][0]["name"], "Dolby Digital 5.1");

    let probe = f.probe_first_segment(&session).await;
    assert_eq!(codec(&probe, "video"), "h264", "video copied: {probe}");
    assert_eq!(codec(&probe, "audio"), "flac", "{probe}");
    let audio = probe["streams"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["codec_type"] == "audio")
        .unwrap();
    assert_eq!(audio["channels"], 6, "surround kept");
}

#[tokio::test]
async fn quality_cap_transcodes_live() {
    let Some(f) = fixture(None).await else { return };
    let (status, session) = f
        .play(json!({ "capabilities": chrome(), "max_bitrate": 100_000 }))
        .await;
    assert_eq!(status, StatusCode::OK, "{session}");
    assert_eq!(session["method"], "transcode");
    let probe = f.probe_first_segment(&session).await;
    assert_eq!(codec(&probe, "video"), "h264");
    assert_eq!(codec(&probe, "audio"), "aac", "capped audio is AAC");
}

#[tokio::test]
async fn text_subtitles_are_served_as_webvtt() {
    let Some(f) = fixture(None).await else { return };
    let (_, session) = f.play(json!({ "capabilities": chrome() })).await;
    let track = &session["subtitle_tracks"][0];
    assert_eq!(track["image"], false);
    let (status, vtt) = f.get(track["url"].as_str().unwrap()).await;
    assert_eq!(status, StatusCode::OK);
    let vtt = String::from_utf8(vtt).unwrap();
    assert!(
        vtt.starts_with("WEBVTT") && vtt.contains("Hello from Lithium"),
        "{vtt}"
    );
}

#[tokio::test]
async fn direct_play_through_the_session_supports_ranges() {
    let Some(f) = fixture(None).await else { return };
    let mut caps = chrome();
    caps["containers"] = json!(["mkv"]);
    caps["audio_codecs"] = json!(["ac3"]);
    let (_, session) = f.play(json!({ "capabilities": caps })).await;
    assert_eq!(session["method"], "direct");
    let request = axum::http::Request::get(session["url"].as_str().unwrap())
        .header("range", "bytes=0-9")
        .body(axum::body::Body::empty())
        .unwrap();
    use tower::ServiceExt;
    let response = f.app.clone().oneshot(request).await.unwrap();
    assert_eq!(response.status(), StatusCode::PARTIAL_CONTENT);
}

#[tokio::test]
async fn session_urls_are_the_authorization_and_expire() {
    let Some(f) = fixture(Some((4, Duration::from_millis(800)))).await else {
        return;
    };
    assert_eq!(
        f.get("/api/v1/playback/notasession/master.m3u8").await.0,
        StatusCode::NOT_FOUND
    );

    let (_, session) = f.play(json!({ "capabilities": chrome() })).await;
    let id = session["session_id"].as_str().unwrap();
    assert_eq!(
        f.get(&format!("/api/v1/playback/{id}/master.m3u8")).await.0,
        StatusCode::OK
    );
    assert_eq!(
        f.get(&format!("/api/v1/playback/{id}/../../etc")).await.0,
        StatusCode::NOT_FOUND
    );

    // The sample converts in well under a second: a finished conversion stays ten times the idle
    // timeout (a player paused, or out of reach a while, finds it again), then goes.
    tokio::time::sleep(Duration::from_millis(1200)).await;
    f.state.transcoder.reap();
    assert_eq!(
        f.get(&format!("/api/v1/playback/{id}/index.m3u8")).await.0,
        StatusCode::OK,
        "a finished conversion idle past the timeout is kept"
    );
    tokio::time::sleep(Duration::from_millis(9_000)).await;
    f.state.transcoder.reap();
    assert_eq!(
        f.get(&format!("/api/v1/playback/{id}/index.m3u8")).await.0,
        StatusCode::NOT_FOUND,
        "idle session stopped"
    );

    let (_, session) = f.play(json!({ "capabilities": chrome() })).await;
    let id = session["session_id"].as_str().unwrap();
    let response = call(
        &f.app,
        Method::DELETE,
        &format!("/api/v1/playback/{id}"),
        None,
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    assert_eq!(
        f.get(&format!("/api/v1/playback/{id}/index.m3u8")).await.0,
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
#[cfg(unix)]
async fn conversions_are_capped() {
    // The first conversion still runs when the second asks, as a film's would (a start waits for
    // its first segment, by when the short sample is converted).
    let bin = tempfile::tempdir().unwrap();
    let lingering = ffmpeg_running(bin.path(), r#"ffmpeg "$@"; exec sleep 60"#);
    let Some(f) = fixture_with(&lingering, Some((1, Duration::from_secs(60)))).await else {
        return;
    };
    let (first, _) = f
        .play(json!({ "capabilities": chrome(), "max_bitrate": 100_000 }))
        .await;
    assert_eq!(first, StatusCode::OK);
    // Another user converting the same file counts against the limit.
    let (_, kid) = common::create_user(&f.app, &f.token, "kid", "admin").await;
    let uri = format!("/api/v1/files/{}/playback", f.file_id);
    let body = json!({ "capabilities": chrome(), "max_bitrate": 100_000 });
    let response = call(&f.app, Method::POST, &uri, Some(&kid), Some(body)).await;
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert!(
        json(response).await["detail"]
            .as_str()
            .unwrap()
            .contains("already converting")
    );
}

#[tokio::test]
#[cfg(unix)]
async fn a_running_conversion_left_unused_stops_at_the_idle_timeout() {
    // FFmpeg still running (a long film): its session stops after the plain idle timeout, not ten times it.
    let bin = tempfile::tempdir().unwrap();
    let lingering = ffmpeg_running(bin.path(), r#"ffmpeg "$@"; exec sleep 60"#);
    let Some(f) = fixture_with(&lingering, Some((4, Duration::from_millis(500)))).await else {
        return;
    };
    let (status, session) = f
        .play(json!({ "capabilities": chrome(), "max_bitrate": 100_000 }))
        .await;
    assert_eq!(status, StatusCode::OK, "{session}");
    let id = session["session_id"].as_str().unwrap();
    tokio::time::sleep(Duration::from_millis(900)).await;
    f.state.transcoder.reap();
    assert_eq!(
        f.get(&format!("/api/v1/playback/{id}/index.m3u8")).await.0,
        StatusCode::NOT_FOUND,
        "a running conversion idle past the timeout is stopped"
    );
}

#[tokio::test]
async fn subtitle_files_next_to_the_video_are_tracks() {
    let Some(f) = fixture(None).await else { return };
    let sidecar = f._media.path().join("Test Pattern (2024).fr.forced.srt");
    std::fs::write(&sidecar, "1\n00:00:02,000 --> 00:00:04,000\nBonjour\n").unwrap();
    let before = std::fs::read(&sidecar).unwrap();

    let (status, session) = f.play(json!({ "capabilities": chrome() })).await;
    assert_eq!(status, StatusCode::OK, "{session}");
    let tracks = session["subtitle_tracks"].as_array().unwrap();
    let external: Vec<&Value> = tracks.iter().filter(|t| t["external"] == true).collect();
    assert_eq!(external.len(), 1, "{tracks:?}");
    assert_eq!(external[0]["index"], -1);
    assert_eq!(external[0]["language"], "fre");
    assert_eq!(external[0]["forced"], true);
    let vtt = common::text(
        call(
            &f.app,
            Method::GET,
            external[0]["url"].as_str().unwrap(),
            None,
            None,
        )
        .await,
    )
    .await;
    assert!(
        vtt.starts_with("WEBVTT") && vtt.contains("Bonjour"),
        "{vtt}"
    );
    assert_eq!(
        std::fs::read(&sidecar).unwrap(),
        before,
        "the file is only read"
    );
    let missing = external[0]["url"]
        .as_str()
        .unwrap()
        .replace("x0.vtt", "x5.vtt");
    assert_eq!(
        call(&f.app, Method::GET, &missing, None, None)
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
}

/// A DLNA TV: no HLS, MPEG-TS or MP4, H.264, AAC.
fn tv() -> Value {
    json!({
        "containers": ["mp4", "mpegts"], "video_codecs": ["h264"], "audio_codecs": ["aac", "mp3"],
        "hls": false, "hdr": false, "max_height": 1080, "max_audio_channels": 2
    })
}

#[tokio::test]
async fn a_progressive_session_streams_one_mpeg_ts_while_it_is_read() {
    use futures_util::StreamExt;
    use tower::ServiceExt;

    let Some(f) = fixture(Some((2, Duration::from_millis(400)))).await else {
        return;
    };
    // From 2 s, with the SRT subtitles (stream 2) drawn in.
    let (status, session) = f
        .play(json!({ "capabilities": tv(), "progressive": true, "start": 2.0, "subtitle_stream": 2 }))
        .await;
    assert_eq!(status, StatusCode::OK, "{session}");
    assert_eq!(session["method"], "transcode", "{session}");
    let url = session["url"].as_str().unwrap().to_owned();
    assert!(url.ends_with("/stream.ts"), "{url}");
    let id = session["session_id"].as_str().unwrap().to_owned();

    let request = axum::http::Request::get(&url)
        .body(axum::body::Body::empty())
        .unwrap();
    let response = f.app.clone().oneshot(request).await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["content-type"], "video/mp2t");
    assert_eq!(response.headers()["transfermode.dlna.org"], "Streaming");
    // Read slowly, past the idle timeout: reading keeps the session alive.
    let mut body = response.into_body().into_data_stream();
    let mut bytes = Vec::new();
    while let Some(chunk) = body.next().await {
        bytes.extend(chunk.unwrap());
        tokio::time::sleep(Duration::from_millis(30)).await;
        f.state.transcoder.reap();
        assert!(
            f.state.transcoder.get(&id).is_some(),
            "reaped while streaming"
        );
    }

    let file = tempfile::NamedTempFile::new().unwrap();
    std::fs::write(file.path(), &bytes).unwrap();
    let out = Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_streams",
            "-show_format",
        ])
        .arg(file.path())
        .output()
        .unwrap();
    let probe: Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(probe["format"]["format_name"], "mpegts", "{probe}");
    assert_eq!(codec(&probe, "video"), "h264", "{probe}");
    assert_eq!(codec(&probe, "audio"), "aac", "{probe}");
    let duration: f64 = probe["format"]["duration"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap();
    let whole = session["duration"].as_f64().unwrap();
    assert!(
        (duration - (whole - 2.0)).abs() < 0.6,
        "from 2 s of {whole}: {duration}"
    );
}

#[tokio::test]
async fn starting_a_session_never_stops_another() {
    use lithium_server::playback::decide::{Decision, Method};

    let (state, _dir) = common::state().await;
    let direct = Decision {
        method: Method::Direct,
        video: None,
        audio: None,
        burn_subtitle: None,
        burn_text: None,
        progressive: false,
        equalizer: None,
        reasons: vec![],
    };
    let file = Path::new("/m/movie.mkv");
    // Two quick starts of one file finish in any order; only the player knows which it keeps.
    let mut ids = Vec::new();
    for _ in 0..2 {
        let session = state
            .transcoder
            .start((1, 0), 7, file, "/m/movie.mkv", &direct, 0.0)
            .await
            .unwrap();
        ids.push(session.id.clone());
    }
    assert!(
        ids.iter().all(|id| state.transcoder.get(id).is_some()),
        "a start stopped a session the player may use"
    );
    // The player closes the one it doesn't keep.
    assert!(state.transcoder.stop(&ids[0]));
    assert!(state.transcoder.get(&ids[1]).is_some());
}

#[tokio::test]
async fn a_song_starts_without_looking_through_its_folder_or_checking_its_share() {
    let media = tempfile::tempdir().unwrap();
    let album = media.path().join("Artist/Album (2020)");
    std::fs::create_dir_all(&album).unwrap();
    let song = album.join("01 - Song.mp3");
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
            "-metadata",
            "track=1",
        ])
        .arg(&song)
        .status()
        .is_ok_and(|s| s.success());
    if !made {
        eprintln!("ffmpeg missing: skipped");
        return;
    }
    // A subtitle file beside it: a song never shows it.
    std::fs::write(
        album.join("01 - Song.srt"),
        "1\n00:00:00,000 --> 00:00:01,000\nHi\n",
    )
    .unwrap();
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;
    let library = common::create_library(&app, &token, "music", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let file: i64 = sqlx::query_scalar("SELECT id FROM media_files WHERE path LIKE '%.mp3'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let uri = format!("/api/v1/files/{file}/playback");
    let body =
        json!({ "capabilities": { "containers": ["mp3"], "audio_codecs": ["mp3"], "hls": true } });
    let started =
        json(call(&app, Method::POST, &uri, Some(&token), Some(body.clone())).await).await;
    assert_eq!(started["method"], "direct");
    assert_eq!(started["subtitle_tracks"], json!([]), "{started}");

    // Gone since (known, so not checked first): it starts, reading it says it's missing.
    std::fs::remove_file(&song).unwrap();
    let response = call(&app, Method::POST, &uri, Some(&token), Some(body)).await;
    assert_eq!(response.status(), StatusCode::OK);
    let session = json(response).await;
    let missing = call(
        &app,
        Method::GET,
        &format!(
            "/api/v1/playback/{}/file",
            session["session_id"].as_str().unwrap()
        ),
        None,
        None,
    )
    .await;
    assert_eq!(missing.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn a_converted_song_is_served_whole_so_apple_starts_it_at_zero() {
    let media = tempfile::tempdir().unwrap();
    let album = media.path().join("Artist/Album (2020)");
    std::fs::create_dir_all(&album).unwrap();
    // A minute (15 segments): a growing playlist would be served at its first few. Short enough to
    // convert well within `SONG_WHOLE_WAIT` on a busy CI machine.
    let made = Command::new("ffmpeg")
        .args([
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:duration=60",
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
    let body =
        json!({ "capabilities": { "containers": ["mp4"], "audio_codecs": ["aac"], "hls": true } });
    let session = json(
        call(
            &app,
            Method::POST,
            &format!("/api/v1/files/{file}/playback"),
            Some(&token),
            Some(body),
        )
        .await,
    )
    .await;
    let url = session["url"].as_str().unwrap();
    assert!(url.ends_with(".m3u8"), "{session}");
    let base = url.rsplit_once('/').unwrap().0;
    let index = call(&app, Method::GET, &format!("{base}/index.m3u8"), None, None).await;
    let index = String::from_utf8(
        axum::body::to_bytes(index.into_body(), usize::MAX)
            .await
            .unwrap()
            .to_vec(),
    )
    .unwrap();
    assert!(index.contains("#EXT-X-ENDLIST"), "{index}");
}

/// A slow server (a NAS, a file on a share) converting a song: its playlist comes at once, the
/// whole song listed, and a segment not written yet comes once it is. Apple's player started a
/// growing playlist only once complete: the whole conversion's time, spent on a spinner.
#[cfg(unix)]
#[tokio::test]
async fn a_slow_song_conversion_is_listed_whole_at_once() {
    let bin = tempfile::tempdir().unwrap();
    // Four times as fast as it plays: the 24 s song takes 6 s.
    let slow = ffmpeg_running(bin.path(), r#"exec ffmpeg -readrate 4 "$@""#);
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
            "sine=frequency=440:duration=24",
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
    let (mut state, data) = common::state().await;
    state.transcoder = Transcoder::new(
        slow,
        data.path().join("transcode"),
        HardwareAcceleration::None,
        4,
        Duration::from_secs(60),
    );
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
    let body =
        json!({ "capabilities": { "containers": ["mp4"], "audio_codecs": ["aac"], "hls": true } });
    let session = json(
        call(
            &app,
            Method::POST,
            &format!("/api/v1/files/{file}/playback"),
            Some(&token),
            Some(body),
        )
        .await,
    )
    .await;
    let base = session["url"]
        .as_str()
        .unwrap()
        .rsplit_once('/')
        .unwrap()
        .0
        .to_owned();
    let asked = std::time::Instant::now();
    let response = call(&app, Method::GET, &format!("{base}/index.m3u8"), None, None).await;
    let index = String::from_utf8(text_bytes(response).await).unwrap();
    assert!(
        asked.elapsed() < Duration::from_secs(2),
        "{:?}",
        asked.elapsed()
    );
    assert!(
        index.contains("#EXT-X-PLAYLIST-TYPE:VOD") && index.contains("#EXT-X-ENDLIST"),
        "{index}"
    );
    let listed: Vec<&str> = index.lines().filter(|l| l.ends_with(".m4s")).collect();
    assert_eq!(listed.len(), 6, "{index}");
    // The last one isn't written yet: it comes once it is.
    let last = call(
        &app,
        Method::GET,
        &format!("{base}/{}", listed[5]),
        None,
        None,
    )
    .await;
    assert_eq!(last.status(), StatusCode::OK);
    // Done: FFmpeg wrote what was listed, and at most the encoder's last frame (under 50 ms) more.
    let done = call(&app, Method::GET, &format!("{base}/index.m3u8"), None, None).await;
    let done = String::from_utf8(text_bytes(done).await).unwrap();
    let written: Vec<(f64, &str)> = done
        .lines()
        .zip(done.lines().skip(1))
        .filter_map(|(info, name)| {
            Some((
                info.strip_prefix("#EXTINF:")?
                    .trim_end_matches(',')
                    .parse()
                    .ok()?,
                name,
            ))
        })
        .collect();
    assert_eq!(
        written
            .iter()
            .take(listed.len())
            .map(|w| w.1)
            .collect::<Vec<_>>(),
        listed,
        "{done}"
    );
    assert!(written[listed.len()..].iter().all(|w| w.0 < 0.05), "{done}");
}

/// An FFmpeg in `dir` whose conversions to HLS run `hls` (a shell line; `"$@"` its arguments).
#[cfg(unix)]
fn ffmpeg_running(dir: &Path, hls: &str) -> std::path::PathBuf {
    use std::os::unix::fs::PermissionsExt;
    let path = dir.join("ffmpeg");
    let script = format!(
        "#!/bin/sh\nfor a; do case \"$a\" in *.m3u8) {hls};; esac; done\nexec ffmpeg \"$@\"\n"
    );
    std::fs::write(&path, script).unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
    path
}

/// tvOS's player never starts a growing playlist whose first answer took a segment's length
/// (4 s): the session's start waits for the first segment, and the playlist then comes at once.
#[cfg(unix)]
#[tokio::test]
async fn a_slow_conversion_answers_the_first_playlist_within_a_segment() {
    let bin = tempfile::tempdir().unwrap();
    // A slow server (a NAS converting at half the film's pace): the 3 s sample, one segment, takes 6 s.
    let slow = ffmpeg_running(bin.path(), r#"exec ffmpeg -readrate 0.5 "$@""#);
    let Some(f) = fixture_with(&slow, None).await else {
        return;
    };
    // The Apple TV's (core/playback.ts `APPLE`): the MKV is repackaged as HLS.
    let apple = json!({
        "containers": ["mp4", "m4v", "mov"], "video_codecs": ["h264", "hevc"],
        "audio_codecs": ["aac", "ac3", "eac3"], "hls": true, "hdr": true
    });
    let (status, session) = f.play(json!({ "capabilities": apple })).await;
    assert_eq!(status, StatusCode::OK, "{session}");
    let asked = std::time::Instant::now();
    let (status, index) = f.get(session["url"].as_str().unwrap()).await;
    let index = String::from_utf8(index).unwrap();
    assert_eq!(status, StatusCode::OK, "{index}");
    assert!(
        asked.elapsed() < Duration::from_secs(4),
        "{:?}",
        asked.elapsed()
    );
    assert!(index.contains("#EXTINF"), "{index}");
}

#[tokio::test]
async fn a_player_reports_its_waits_and_a_stall_is_logged_as_a_warning() {
    use lithium_server::logbuffer;
    use tracing_subscriber::layer::SubscriberExt;
    use tracing_subscriber::util::SubscriberInitExt;
    let _ = tracing_subscriber::registry()
        .with(logbuffer::BufferLayer::new(&[logbuffer::recent()]))
        .try_init();
    let Some(f) = fixture(None).await else { return };
    let mut caps = chrome();
    caps["containers"] = json!(["mkv"]);
    caps["audio_codecs"] = json!(["ac3"]);
    let (_, session) = f.play(json!({ "capabilities": caps })).await;
    let id = session["session_id"].as_str().unwrap();
    let uri = format!("/api/v1/playback/{id}/waits");
    let report = json!({ "kind": "stall", "waited_ms": 5200, "position": 61.4, "ahead": 0.5, "held": 0, "reopened": false, "cache_failed": 3, "cache_idle_ms": 1200 });

    // The session id is the authorization: no token.
    let response = call(&f.app, Method::POST, &uri, None, Some(report.clone())).await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    let lines = logbuffer::recent().after(0);
    let line = lines
        .iter()
        .find(|l| l.message == "playback stalled")
        .expect("the stall line");
    assert_eq!(line.level, "WARN");
    for field in [
        "waited_ms=5200",
        "cache_failed=3",
        "cache_idle_ms=1200",
        "position=\"61\"",
        "ahead=\"0\"",
        "method=Direct",
        "kind=Stall",
    ] {
        assert!(line.fields.contains(field), "{field} in {}", line.fields);
    }

    let seek = json!({ "kind": "seek", "waited_ms": 1500, "position": 10, "ahead": 0 });
    let response = call(&f.app, Method::POST, &uri, None, Some(seek)).await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    assert!(
        logbuffer::recent()
            .after(0)
            .iter()
            .any(|l| l.message == "playback waited" && l.level == "INFO")
    );

    let bad = json!({ "kind": "stall", "waited_ms": 10, "position": -1, "ahead": 0 });
    let response = call(&f.app, Method::POST, &uri, None, Some(bad)).await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    let response = call(
        &f.app,
        Method::POST,
        "/api/v1/playback/nope/waits",
        None,
        Some(report.clone()),
    )
    .await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);

    // The stream is gone (the server restarted under the player): logged all the same, once a
    // second at most, as anyone can send one.
    let gone = format!("/api/v1/playback/{}/waits", uuid::Uuid::new_v4().simple());
    for _ in 0..3 {
        let response = call(&f.app, Method::POST, &gone, None, Some(report.clone())).await;
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
    }
    let lines = logbuffer::recent().after(0);
    let lost: Vec<_> = lines
        .iter()
        .filter(|l| l.message == "playback waited on a stream that was gone")
        .collect();
    assert_eq!(lost.len(), 1);
    assert!(
        lost[0].fields.contains("waited_ms=5200"),
        "{}",
        lost[0].fields
    );
}

/// The server restarts under a film (an update): what was converted plays on from the same
/// addresses; a conversion cut short is gone (its playlist would end the film early).
#[tokio::test]
#[cfg(unix)]
async fn a_finished_stream_plays_on_after_the_server_restarts() {
    let restarted = |root: &Path| {
        Transcoder::new(
            "ffmpeg".into(),
            root.to_path_buf(),
            HardwareAcceleration::None,
            4,
            Duration::from_millis(500),
        )
    };
    let Some(mut f) = fixture(Some((4, Duration::from_secs(60)))).await else {
        return;
    };
    let root = f._data.path().join("transcode");
    let (_, session) = f
        .play(json!({ "capabilities": chrome(), "start": 1.0 }))
        .await;
    let id = session["session_id"].as_str().unwrap().to_owned();
    let url = format!("/api/v1/playback/{id}");
    let mut playlist = String::new();
    for _ in 0..100 {
        playlist = String::from_utf8(f.get(&format!("{url}/index.m3u8")).await.1).unwrap();
        if playlist.contains("#EXT-X-ENDLIST") {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert!(playlist.contains("#EXT-X-ENDLIST"), "{playlist}");
    // FFmpeg writes the end, then exits.
    tokio::time::sleep(Duration::from_millis(500)).await;

    f.state.transcoder.shutdown();
    f.state.transcoder = restarted(&root);
    f.app = build_router(f.state.clone(), None);
    let (status, again) = f.get(&format!("{url}/index.m3u8")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(String::from_utf8(again).unwrap(), playlist);
    let segment = playlist.lines().find(|l| l.ends_with(".m4s")).unwrap();
    assert_eq!(f.get(&format!("{url}/{segment}")).await.0, StatusCode::OK);
    let kept = f.state.transcoder.active();
    assert_eq!(
        (kept.len(), kept[0].file_id, kept[0].start),
        (1, f.file_id, 1.0)
    );
    // Its subtitles too, and nothing of what's kept about it is served.
    let (status, vtt) = f.get(&format!("{url}/subtitles/2.vtt")).await;
    assert_eq!(status, StatusCode::OK);
    assert!(
        String::from_utf8(vtt)
            .unwrap()
            .contains("Hello from Lithium")
    );
    assert_eq!(
        f.get(&format!("{url}/.session.json")).await.0,
        StatusCode::NOT_FOUND
    );
    // Nobody comes back for it: it goes like any other, its files too.
    tokio::time::sleep(Duration::from_millis(5_300)).await;
    f.state.transcoder.reap();
    assert!(f.state.transcoder.active().is_empty());
    tokio::time::sleep(Duration::from_millis(800)).await;
    assert!(!root.join(&id).exists());

    // Still converting when the server stops.
    let bin = tempfile::tempdir().unwrap();
    f.state.transcoder = Transcoder::new(
        ffmpeg_running(bin.path(), r#"ffmpeg "$@"; exec sleep 60"#),
        root.clone(),
        HardwareAcceleration::None,
        4,
        Duration::from_secs(60),
    );
    f.app = build_router(f.state.clone(), None);
    let (status, session) = f.play(json!({ "capabilities": chrome() })).await;
    assert_eq!(status, StatusCode::OK, "{session}");
    let id = session["session_id"].as_str().unwrap();
    f.state.transcoder.shutdown();
    let next = restarted(&root);
    assert!(next.get(id).is_none());
    assert!(!root.join(id).exists());
}

/// Reading an embedded track takes the whole file (minutes on a slow disk): the cues around the
/// position come at once, the track's timing doesn't wait for it, and the whole follows.
#[tokio::test]
#[cfg(unix)]
async fn subtitles_show_before_the_whole_track_is_read() {
    use std::os::unix::fs::PermissionsExt;
    let bin = tempfile::tempdir().unwrap();
    let slow = bin.path().join("ffmpeg");
    // Slow to read a whole track; quick for a part of it (`-t`).
    let script =
        "#!/bin/sh\ncase \"$*\" in *' -t '*) ;; *webvtt*) sleep 4;; esac\nexec ffmpeg \"$@\"\n";
    std::fs::write(&slow, script).unwrap();
    std::fs::set_permissions(&slow, std::fs::Permissions::from_mode(0o755)).unwrap();
    let Some(f) = fixture_with(&slow, None).await else {
        return;
    };
    let (_, session) = f.play(json!({ "capabilities": chrome() })).await;
    let id = session["session_id"].as_str().unwrap();
    let track = format!("/api/v1/playback/{id}/subtitles/2");
    let asked = std::time::Instant::now();
    let part = call(
        &f.app,
        Method::GET,
        &format!("{track}.vtt?at=2"),
        None,
        None,
    )
    .await;
    assert_eq!(part.status(), StatusCode::OK);
    assert_eq!(part.headers()["x-lithium-partial"], "1");
    let part = common::text(part).await;
    // To the hundredth: FFmpeg 6 (Ubuntu's) counts the sound's few milliseconds of lead-in.
    let cue = |vtt: &str| {
        vtt.contains("00:00:01.00") && vtt.contains("> 00:00:03.00") && vtt.contains("Hello from")
    };
    assert!(cue(&part), "{part}");
    let timing = call(
        &f.app,
        Method::GET,
        &format!("{track}/timing"),
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(timing.status(), StatusCode::OK);
    let missing = format!("/api/v1/playback/{id}/subtitles/9/timing");
    let missing = call(&f.app, Method::GET, &missing, Some(&f.token), None).await;
    assert_eq!(missing.status(), StatusCode::NOT_FOUND);
    assert!(
        asked.elapsed() < Duration::from_secs(3),
        "{:?}",
        asked.elapsed()
    );

    // Without a position (every other app): the whole track, as always; then there's no part to give.
    let whole = call(&f.app, Method::GET, &format!("{track}.vtt"), None, None).await;
    assert!(whole.headers().get("x-lithium-partial").is_none());
    let whole = common::text(whole).await;
    assert!(cue(&whole), "{whole}");
    let ready = call(
        &f.app,
        Method::GET,
        &format!("{track}.vtt?at=2"),
        None,
        None,
    )
    .await;
    assert!(ready.headers().get("x-lithium-partial").is_none());
}

/// An episode's subtitles shown: the next episode's are read while it plays.
#[tokio::test]
async fn the_next_episodes_subtitles_are_read_ahead() {
    let media = tempfile::tempdir().unwrap();
    let season = media.path().join("Show/Season 01");
    std::fs::create_dir_all(&season).unwrap();
    if !sample_mkv(&season.join("Show S01E01.mkv")) {
        return;
    }
    std::fs::copy(
        season.join("Show S01E01.mkv"),
        season.join("Show S01E02.mkv"),
    )
    .unwrap();
    let (state, data) = common::state().await;
    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;
    let library = common::create_library(&app, &token, "shows", media.path()).await;
    state
        .scanner
        .wait_idle(library["id"].as_i64().unwrap())
        .await;
    let file = |name: &'static str| {
        let db = state.db.clone();
        async move {
            sqlx::query_scalar::<_, i64>("SELECT id FROM media_files WHERE path LIKE ?")
                .bind(format!("%{name}%"))
                .fetch_one(&db)
                .await
                .unwrap()
        }
    };
    let (first, second) = (file("S01E01").await, file("S01E02").await);
    let uri = format!("/api/v1/files/{first}/playback");
    let body = json!({ "capabilities": chrome() });
    let session = json(call(&app, Method::POST, &uri, Some(&token), Some(body)).await).await;
    let vtt = session["subtitle_tracks"][0]["url"].as_str().unwrap();
    assert_eq!(
        call(&app, Method::GET, vtt, None, None).await.status(),
        StatusCode::OK
    );
    let cache = data.path().join("subtitles-cache");
    let ahead = || {
        std::fs::read_dir(&cache).unwrap().flatten().any(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            name.starts_with(&format!("{second}-")) && name.ends_with("-2.vtt")
        })
    };
    for _ in 0..100 {
        if ahead() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    panic!("the next episode's track wasn't read");
}

/// The file goes away halfway (its NAS restarts): FFmpeg ends the playlist there and exits well.
/// That isn't the film's end: the playlist stays open, and the stream isn't kept as a whole one.
#[cfg(unix)]
#[tokio::test]
async fn a_conversion_cut_short_never_ends_the_film() {
    use std::os::unix::fs::PermissionsExt;
    let Some(mut f) = fixture(Some((4, Duration::from_secs(60)))).await else {
        return;
    };
    let script = f._data.path().join("cut-ffmpeg");
    std::fs::write(
        &script,
        r##"#!/bin/sh
for last; do :; done
case "$last" in *.m3u8) ;; *) exit ;; esac
dir=$(dirname "$last")
printf '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=16x16\nindex.m3u8\n' > "$dir/master.m3u8"
printf '#EXTM3U\n#EXT-X-PLAYLIST-TYPE:EVENT\n#EXTINF:4.0,\nseg00000.m4s\n#EXT-X-ENDLIST\n' > "$dir/index.m3u8"
echo '[in#0/matroska,webm @ 0x1] Error during demuxing: Input/output error' >&2
"##,
    )
    .unwrap();
    std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
    f.state.transcoder = Transcoder::new(
        script,
        f._data.path().join("transcode-cut"),
        HardwareAcceleration::None,
        4,
        Duration::from_secs(60),
    );
    f.app = build_router(f.state.clone(), None);
    let (_, session) = f.play(json!({ "capabilities": chrome() })).await;
    let id = session["session_id"].as_str().unwrap().to_owned();
    tokio::time::sleep(Duration::from_millis(700)).await;
    let (status, playlist) = f.get(&format!("/api/v1/playback/{id}/index.m3u8")).await;
    let playlist = String::from_utf8(playlist).unwrap();
    assert_eq!(status, StatusCode::OK, "{playlist}");
    assert!(playlist.contains("seg00000.m4s"), "{playlist}");
    assert!(!playlist.contains("#EXT-X-ENDLIST"), "{playlist}");
    f.state.transcoder.shutdown();
    assert!(
        !f._data
            .path()
            .join(format!("transcode-cut/{id}/.session.json"))
            .exists()
    );
}
