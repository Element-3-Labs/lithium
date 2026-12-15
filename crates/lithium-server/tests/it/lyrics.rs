use crate::common;

use std::path::Path;

use axum::http::{Method, StatusCode};
use common::{call, create_library, json, setup_owner};
use lithium_server::build_router;
use serde_json::{Value, json};

/// A few silent MPEG frames with ID3v2 tags, lyrics among them.
fn write_mp3_with_lyrics(path: &Path, lyrics: &str) {
    use lofty::config::WriteOptions;
    use lofty::prelude::{Accessor, ItemKey, TagExt};
    use lofty::tag::{Tag, TagType};

    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mut frame = vec![0u8; 417];
    frame[..4].copy_from_slice(&[0xFF, 0xFB, 0x90, 0x64]);
    std::fs::write(path, frame.repeat(20)).unwrap();
    let mut tag = Tag::new(TagType::Id3v2);
    tag.set_artist("Bea".into());
    tag.set_album("Early".into());
    tag.set_title("Tagged".into());
    tag.set_track(1);
    tag.insert_text(ItemKey::UnsyncLyrics, lyrics.into());
    tag.save_to_path(path, WriteOptions::default()).unwrap();
}

#[tokio::test]
async fn lyrics_from_a_sidecar_or_the_tags() {
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let media = tempfile::tempdir().unwrap();
    write_mp3_with_lyrics(
        &media.path().join("Bea/Early (2001)/01 - Tagged.mp3"),
        "Words in the tag\nSecond line",
    );
    let album = media.path().join("Bea/Early (2001)");
    std::fs::write(album.join("02 - Synced.mp3"), "").unwrap();
    std::fs::write(
        album.join("02 - Synced.lrc"),
        "[ar:Bea]\n[00:01.50]Hello\n[00:00.20]Intro\n",
    )
    .unwrap();
    std::fs::write(album.join("03 - Silent.mp3"), "").unwrap();
    let library = create_library(&app, &owner, "music", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;

    let response = call(
        &app,
        Method::GET,
        &format!("/api/v1/libraries/{library}/playable"),
        Some(&owner),
        None,
    )
    .await;
    let songs = json(response).await;
    let id = |title: &str| {
        songs
            .as_array()
            .unwrap()
            .iter()
            .find(|s| s["title"] == title)
            .unwrap()["id"]
            .as_i64()
            .unwrap()
    };
    let lyrics = |id: i64| {
        let app = app.clone();
        let owner = owner.clone();
        async move {
            let response = call(
                &app,
                Method::GET,
                &format!("/api/v1/items/{id}/lyrics"),
                Some(&owner),
                None,
            )
            .await;
            let status = response.status();
            (
                status,
                if status.is_success() {
                    json(response).await
                } else {
                    Value::Null
                },
            )
        }
    };

    let (status, synced) = lyrics(id("Synced")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        synced,
        json!({ "synced": [{ "at_ms": 200, "text": "Intro" }, { "at_ms": 1500, "text": "Hello" }], "plain": "Intro\nHello" })
    );
    let (status, tagged) = lyrics(id("Tagged")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        tagged,
        json!({ "synced": null, "plain": "Words in the tag\nSecond line" })
    );
    assert_eq!(lyrics(id("Silent")).await.0, StatusCode::NOT_FOUND);
    // Without a session, nothing.
    let anonymous = call(
        &app,
        Method::GET,
        &format!("/api/v1/items/{}/lyrics", id("Synced")),
        None,
        None,
    )
    .await;
    assert_eq!(anonymous.status(), StatusCode::UNAUTHORIZED);
}

/// A fake LRCLIB: `/search` knows "Found" (synced) and "Plain" (plain words), counting calls.
async fn fake_lrclib() -> (String, std::sync::Arc<std::sync::atomic::AtomicUsize>) {
    use axum::extract::{Query, State};
    use std::sync::atomic::{AtomicUsize, Ordering};
    let calls = std::sync::Arc::new(AtomicUsize::new(0));
    let search = |State(calls): State<std::sync::Arc<AtomicUsize>>,
                  Query(q): Query<std::collections::HashMap<String, String>>| async move {
        calls.fetch_add(1, Ordering::SeqCst);
        axum::Json(match q.get("track_name").map(String::as_str) {
            Some("Found") => {
                json!([{ "syncedLyrics": "[00:01.00]Found it", "plainLyrics": "Found it", "instrumental": false, "duration": 180.0 }])
            }
            Some("Plain") => {
                json!([{ "syncedLyrics": null, "plainLyrics": "Only words", "instrumental": false, "duration": 180.0 }])
            }
            _ => json!([]),
        })
    };
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let app = axum::Router::new()
        .route("/search", axum::routing::get(search))
        .with_state(calls.clone());
    tokio::spawn(axum::serve(listener, app).into_future());
    (base, calls)
}

#[tokio::test]
async fn lyrics_downloaded_from_lrclib_and_kept_where_artwork_goes() {
    use std::sync::atomic::Ordering;
    let (base, calls) = fake_lrclib().await;
    let offline = "http://127.0.0.1:9".to_owned();
    let urls = lithium_server::metadata::ProviderUrls {
        tmdb_api: offline.clone(),
        tmdb_images: offline.clone(),
        tvmaze_api: offline.clone(),
        musicbrainz_api: offline.clone(),
        cover_art: offline.clone(),
        tvdb_api: offline.clone(),
        omdb_api: offline.clone(),
        opensubtitles_api: offline.clone(),
        listenbrainz_api: offline.clone(),
        lrclib_api: base,
        trakt_api: "http://127.0.0.1:9".into(),
        simkl_api: "http://127.0.0.1:9".into(),
        letterboxd: "http://127.0.0.1:9".into(),
        radio_browser: offline,
        sonic_model: "http://127.0.0.1:9".into(),
        hugging_face: "http://127.0.0.1:9".into(),
        lastfm_api: "http://127.0.0.1:9".into(),
        lastfm_auth: "http://127.0.0.1:9".into(),
    };
    let data = tempfile::tempdir().unwrap();
    let state = lithium_server::AppState::open_with(data.path(), urls)
        .await
        .unwrap();
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let media = tempfile::tempdir().unwrap();
    let album = media.path().join("Bea/Early (2001)");
    std::fs::create_dir_all(&album).unwrap();
    for name in ["01 - Found", "02 - Plain", "03 - Unknown", "04 - Own"] {
        std::fs::write(album.join(format!("{name}.mp3")), "").unwrap();
    }
    std::fs::write(album.join("04 - Own.lrc"), "[00:02.00]Mine").unwrap();
    let library = create_library(&app, &owner, "music", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let songs = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/libraries/{library}/playable"),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    let id = |title: &str| {
        songs
            .as_array()
            .unwrap()
            .iter()
            .find(|s| s["title"] == title)
            .unwrap()["id"]
            .as_i64()
            .unwrap()
    };
    let lyrics = |method: Method, id: i64| {
        let (app, owner) = (app.clone(), owner.clone());
        async move {
            let response = call(
                &app,
                method,
                &format!("/api/v1/items/{id}/lyrics"),
                Some(&owner),
                None,
            )
            .await;
            let status = response.status();
            (
                status,
                if status.is_success() {
                    json(response).await
                } else {
                    Value::Null
                },
            )
        }
    };

    // Kept in the server's data folder (the default storage): nothing written beside the song.
    let (status, found) = lyrics(Method::POST, id("Found")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        found["synced"],
        json!([{ "at_ms": 1000, "text": "Found it" }])
    );
    assert!(!album.join("01 - Found.lrc").exists());
    assert_eq!(
        lyrics(Method::GET, id("Found")).await.1["synced"],
        found["synced"]
    );
    // A song LRCLIB doesn't know: 404, and still none afterwards.
    assert_eq!(
        lyrics(Method::POST, id("Unknown")).await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        lyrics(Method::GET, id("Unknown")).await.0,
        StatusCode::NOT_FOUND
    );
    // A song with its own lyrics gets them, without asking LRCLIB.
    let before = calls.load(Ordering::SeqCst);
    assert_eq!(
        lyrics(Method::POST, id("Own")).await.1["synced"],
        json!([{ "at_ms": 2000, "text": "Mine" }])
    );
    assert_eq!(calls.load(Ordering::SeqCst), before);

    // Artwork next to the media: plain words go beside the song as `.txt`.
    let patched = call(
        &app,
        Method::PATCH,
        &format!("/api/v1/libraries/{library}"),
        Some(&owner),
        Some(json!({ "artwork_storage": "media" })),
    )
    .await;
    assert!(patched.status().is_success(), "{}", patched.status());
    let (status, plain) = lyrics(Method::POST, id("Plain")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(plain["plain"], "Only words");
    assert_eq!(
        std::fs::read_to_string(album.join("02 - Plain.txt")).unwrap(),
        "Only words"
    );
}
