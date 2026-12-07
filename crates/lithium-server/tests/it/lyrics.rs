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
