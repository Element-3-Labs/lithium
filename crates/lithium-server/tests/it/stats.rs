use crate::common;

use axum::http::{Method, StatusCode};
use common::{call, create_library, create_user, json, setup_owner};
use lithium_server::build_router;
use serde_json::{Value, json};

/// Media info as the analysis worker stores it.
fn probe(width: i64, height: i64, codec: &str, audio: &str, profile: Option<&str>) -> String {
    json!({
        "container": "mkv", "duration": 6000.0, "bitrate": 8_000_000,
        "video": [{ "index": 0, "codec": codec, "profile": null, "width": width, "height": height,
                    "frame_rate": 24.0, "bit_depth": 10, "hdr": if width > 3000 { Some("HDR10") } else { None } }],
        "audio": [{ "index": 1, "codec": audio, "profile": profile, "channels": 8,
                    "sample_rate": 48000, "language": "eng", "title": null, "default": true }],
        "subtitles": []
    })
    .to_string()
}

fn count(list: &Value, label: &str) -> i64 {
    list.as_array()
        .unwrap()
        .iter()
        .find(|c| c["label"] == label)
        .map_or(0, |c| c["count"].as_i64().unwrap())
}

#[tokio::test]
async fn the_overview_counts_the_collection_and_its_quality() {
    let media = tempfile::tempdir().unwrap();
    for name in ["Alpha (2001)", "Beta (1999)", "Gamma (1987)"] {
        std::fs::create_dir(media.path().join(name)).unwrap();
        std::fs::write(media.path().join(name).join(format!("{name}.mkv")), b"x").unwrap();
    }
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let library = create_library(&app, &owner, "movies", media.path()).await;
    state
        .scanner
        .wait_idle(library["id"].as_i64().unwrap())
        .await;

    // Media info for two files; the third is unreadable.
    let files: Vec<(i64, String)> = sqlx::query_as(
        "SELECT f.id, i.title FROM media_files f JOIN items i ON i.id = f.item_id ORDER BY i.title",
    )
    .fetch_all(&state.db)
    .await
    .unwrap();
    assert_eq!(files.len(), 3);
    let infos = [
        Some(probe(
            3840,
            1600,
            "hevc",
            "truehd",
            Some("Dolby TrueHD + Dolby Atmos"),
        )),
        Some(probe(1920, 800, "h264", "ac3", None)),
        None,
    ];
    for ((id, _), info) in files.iter().zip(infos) {
        sqlx::query("UPDATE media_files SET probe = ?, probe_error = ? WHERE id = ?")
            .bind(&info)
            .bind(info.is_none().then_some("not a readable media file"))
            .bind(id)
            .execute(&state.db)
            .await
            .unwrap();
    }
    sqlx::query(
        "UPDATE items SET genres = '[\"Drama\",\"Thriller\"]', runtime = 100 WHERE kind = 'movie'",
    )
    .execute(&state.db)
    .await
    .unwrap();

    let stats = json(call(&app, Method::GET, "/api/v1/stats", Some(&owner), None).await).await;
    assert_eq!(count(&stats["counts"], "movie"), 3);
    assert_eq!(
        (stats["files"].as_i64(), stats["analysed"].as_i64()),
        (Some(3), Some(2))
    );
    // Two probed files of 6000 s, and the unreadable one by its 100-minute runtime.
    assert_eq!(stats["total_seconds"], 6000.0 * 2.0 + 6000.0);
    assert_eq!(stats["libraries"][0]["items"], 3);
    assert_eq!(count(&stats["resolutions"], "4K"), 1);
    assert_eq!(count(&stats["resolutions"], "1080p"), 1);
    assert_eq!(count(&stats["video_codecs"], "HEVC"), 1);
    assert_eq!(count(&stats["hdr"], "HDR10"), 1);
    assert_eq!(count(&stats["hdr"], "SDR"), 1);
    assert_eq!(count(&stats["audio_formats"], "TrueHD Atmos"), 1);
    assert_eq!(count(&stats["audio_formats"], "Dolby Digital"), 1);
    assert_eq!(count(&stats["channels"], "7.1"), 2);
    assert_eq!(count(&stats["containers"], "MKV"), 2);
    assert_eq!(stats["bitrate_max"], 8_000_000);
    assert_eq!(count(&stats["genres"], "Drama"), 3);
    assert_eq!(count(&stats["decades"], "1980"), 1);
    assert_eq!(count(&stats["decades"], "1990"), 1);
    assert_eq!(count(&stats["decades"], "2000"), 1);
    assert_eq!(stats["recently_added"].as_array().unwrap().len(), 3);
    let unreadable = stats["attention"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["kind"] == "unreadable")
        .expect("unreadable files listed");
    assert_eq!(unreadable["count"], 1);
    assert_eq!(unreadable["examples"][0]["title"], files[2].1.as_str());
    assert!(!stats["disks"].as_array().unwrap().is_empty());

    // Plays: reports close together continue a play; a report after a long pause starts one.
    let movie = sqlx::query_scalar::<_, i64>("SELECT id FROM items WHERE kind = 'movie' LIMIT 1")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let progress = format!("/api/v1/items/{movie}/progress");
    for position in [10.0, 12.0] {
        let body = json!({ "position": position, "duration": 6000.0 });
        let response = call(&app, Method::PUT, &progress, Some(&owner), Some(body)).await;
        assert_eq!(response.status(), StatusCode::OK);
    }
    let activity = json(
        call(
            &app,
            Method::GET,
            "/api/v1/stats/activity?days=7",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(activity["now_playing"][0]["item_id"], movie);
    assert_eq!(activity["now_playing"][0]["method"], "direct");

    let days = activity["days"].as_array().unwrap();
    assert_eq!(days.len(), 7);
    assert_eq!(days[6]["plays"], 1);
    assert_eq!(activity["top_titles"][0]["id"], movie);
    assert_eq!(activity["top_users"][0]["plays"], 1);
    // The play knows its device and that the file played as is.
    let device = activity["top_devices"][0]["name"]
        .as_str()
        .unwrap()
        .to_owned();
    assert_eq!(activity["top_devices"][0]["plays"], 1);

    // A track counts under its album, with its artist, and not among the watched titles.
    let mut parent: Option<i64> = None;
    for (kind, title) in [
        ("artist", "Muse"),
        ("album", "Absolution"),
        ("track", "Hysteria"),
    ] {
        parent = Some(
            sqlx::query_scalar(
                "INSERT INTO items (library_id, parent_id, kind, title, sort_title, match_key, added_at)
                 SELECT library_id, ?, ?, ?, ?, ?, '2026-01-01' FROM items WHERE id = ? RETURNING id",
            )
            .bind(parent)
            .bind(kind)
            .bind(title)
            .bind(title.to_lowercase())
            .bind(title.to_lowercase())
            .bind(movie)
            .fetch_one(&state.db)
            .await
            .unwrap(),
        );
    }
    sqlx::query(
        "INSERT INTO plays (user_id, item_id, started_at, updated_at, last_position, duration, seconds)
         SELECT user_id, ?, started_at, started_at, 200, 220, 200 FROM plays LIMIT 1",
    )
    .bind(parent)
    .execute(&state.db)
    .await
    .unwrap();
    let activity = json(
        call(
            &app,
            Method::GET,
            "/api/v1/stats/activity?days=7",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(
        activity["top_albums"][0]["title"], "Absolution",
        "{activity}"
    );
    assert_eq!(activity["top_albums"][0]["artist"], "Muse");
    assert_eq!(activity["top_titles"].as_array().unwrap().len(), 1);

    // The person's history: newest first, the song with its album, the film with its device.
    let me = json(call(&app, Method::GET, "/api/v1/me", Some(&owner), None).await).await;
    let history = format!("/api/v1/stats/people/{}", me["id"]);
    let history = json(call(&app, Method::GET, &history, Some(&owner), None).await).await;
    let plays = history["plays"].as_array().unwrap();
    assert_eq!(plays.len(), 2, "{history}");
    let film = plays.iter().find(|p| p["item_id"] == movie).unwrap();
    assert_eq!(film["device"], device.as_str());
    assert_eq!(film["method"], "direct");
    let song = plays.iter().find(|p| p["kind"] == "track").unwrap();
    assert_eq!(song["parent"], "Absolution");
    let missing = call(
        &app,
        Method::GET,
        "/api/v1/stats/people/9999",
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(missing.status(), StatusCode::NOT_FOUND);

    sqlx::query("UPDATE plays SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-2 hours')")
        .execute(&state.db)
        .await
        .unwrap();
    let body = json!({ "position": 20.0, "duration": 6000.0 });
    call(&app, Method::PUT, &progress, Some(&owner), Some(body)).await;
    let plays: i64 = sqlx::query_scalar("SELECT count(*) FROM plays WHERE item_id = ?")
        .bind(movie)
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(plays, 2);

    // Administrators only.
    let (_, sam) = create_user(&app, &owner, "sam", "user").await;
    for uri in ["/api/v1/stats", "/api/v1/stats/activity"] {
        let response = call(&app, Method::GET, uri, Some(&sam), None).await;
        assert_eq!(response.status(), StatusCode::FORBIDDEN, "{uri}");
    }

    // A song playing shows its album's cover.
    let artist: i64 = sqlx::query_scalar(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at)
         SELECT library_id, 'artist', 'Muse', 'Muse', 'artist:muse', '2026-01-01T00:00:00Z' FROM items WHERE id = ? RETURNING id",
    )
    .bind(movie)
    .fetch_one(&state.db)
    .await
    .unwrap();
    let album: i64 = sqlx::query_scalar(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at, poster_remote, parent_id)
         SELECT library_id, 'album', 'Origin', 'Origin', 'album:origin', '2026-01-01T00:00:00Z', 'https://example.org/cover.jpg', ?
         FROM items WHERE id = ? RETURNING id",
    )
    .bind(artist)
    .bind(movie)
    .fetch_one(&state.db)
    .await
    .unwrap();
    let track: i64 = sqlx::query_scalar(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at, parent_id)
         SELECT library_id, 'track', 'Plug In Baby', 'Plug In Baby', 'track:plug', '2026-01-01T00:00:00Z', ? FROM items WHERE id = ? RETURNING id",
    )
    .bind(album)
    .bind(album)
    .fetch_one(&state.db)
    .await
    .unwrap();
    let body = json!({ "position": 5.0, "duration": 220.0 });
    let response = call(
        &app,
        Method::PUT,
        &format!("/api/v1/items/{track}/progress"),
        Some(&owner),
        Some(body),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    // An earlier recent play of the same song (an offline report, another device) is not listed twice.
    sqlx::query(
        "INSERT INTO plays (user_id, item_id, started_at, updated_at, last_position, duration)
         SELECT user_id, item_id, started_at, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-10 seconds'), 99, 220
         FROM plays WHERE item_id = ?",
    )
    .bind(track)
    .execute(&state.db)
    .await
    .unwrap();
    let activity = json(
        call(
            &app,
            Method::GET,
            "/api/v1/stats/activity?days=7",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    let songs: Vec<_> = activity["now_playing"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|p| p["item_id"] == track)
        .collect();
    assert_eq!(songs.len(), 1, "{songs:?}");
    assert_eq!(songs[0]["position"], 5.0, "the latest play wins");
    // The song played before it on the same device, ended seconds ago, isn't playing anymore.
    let before: i64 = sqlx::query_scalar(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at, parent_id)
         SELECT library_id, 'track', 'Earlier', 'Earlier', 'earlier', added_at, parent_id FROM items WHERE id = ?
         RETURNING id",
    )
    .bind(track)
    .fetch_one(&state.db)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO plays (user_id, item_id, started_at, updated_at, last_position, duration, device)
         SELECT user_id, ?, started_at, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-20 seconds'), 220, 220, device
         FROM plays WHERE item_id = ? ORDER BY id LIMIT 1",
    )
    .bind(before)
    .bind(track)
    .execute(&state.db)
    .await
    .unwrap();
    let activity = json(
        call(
            &app,
            Method::GET,
            "/api/v1/stats/activity?days=7",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    let playing: Vec<_> = activity["now_playing"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|p| p["item_id"] == before || p["item_id"] == track)
        .map(|p| p["item_id"].clone())
        .collect();
    assert_eq!(playing, vec![json!(track)], "only the song playing now");
    let song = activity["now_playing"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["item_id"] == track)
        .expect("the song plays");
    assert!(
        song["poster_url"]
            .as_str()
            .unwrap_or("")
            .starts_with(&format!("/api/v1/items/{album}/images/poster")),
        "{song}"
    );
    assert_eq!(song["album"], "Origin");
    assert_eq!(song["artist"], "Muse");
    assert_eq!(song["album_id"], album);
    assert_eq!(song["artist_id"], artist);
}

#[tokio::test]
async fn the_server_reports_its_machine_and_counts_to_admins() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (_, sam) = create_user(&app, &owner, "sam", "user").await;
    sqlx::query("INSERT INTO indexers (name, kind, url, enabled, created_at) VALUES ('Feed', 'torznab', 'http://127.0.0.1:9', 0, '2026-01-01T00:00:00Z')")
        .execute(&state.db)
        .await
        .unwrap();

    let get = |token: String| {
        let app = app.clone();
        async move {
            call(
                &app,
                Method::GET,
                "/api/v1/stats/system",
                Some(&token),
                None,
            )
            .await
        }
    };
    assert_eq!(get(sam).await.status(), StatusCode::FORBIDDEN);
    let first = json(get(owner.clone()).await).await;
    let stats = json(get(owner).await).await;
    assert_eq!(stats["counts"]["users"], 2);
    assert_eq!(stats["counts"]["friends"], 0);
    assert_eq!(
        (
            stats["counts"]["indexers"].clone(),
            stats["counts"]["indexers_enabled"].clone()
        ),
        (json!(1), json!(0))
    );
    assert_eq!(stats["counts"]["libraries"], 0);
    assert_eq!(stats["playing"]["sessions"], 0);
    assert!(stats["cpu"]["cores"].as_u64().unwrap() >= 1, "{stats}");
    assert!(stats["memory"]["total"].as_u64().unwrap() > 0);
    assert!(
        stats["memory"]["server"].as_u64().unwrap() > 0,
        "the server's own memory: {stats}"
    );
    for percent in [
        &stats["cpu"]["server_percent"],
        &stats["cpu"]["machine_percent"],
    ] {
        let p = percent.as_f64().unwrap();
        assert!((0.0..=100.0).contains(&p), "{p}");
    }
    assert!(stats["network"]["received_per_second"].as_f64().unwrap() >= 0.0);
    assert!(first["version"].is_string());
}

#[tokio::test]
async fn admins_see_where_the_data_is_and_how_the_server_runs() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (_, sam) = create_user(&app, &owner, "sam", "user").await;
    let uri = "/api/v1/stats/server";
    let refused = call(&app, Method::GET, uri, Some(&sam), None).await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);

    let about = json(call(&app, Method::GET, uri, Some(&owner), None).await).await;
    assert_eq!(
        about["setup"]["data_dir"],
        state.data_dir.to_string_lossy().as_ref()
    );
    assert_eq!(about["setup"]["data_dir_source"], "flag");
    assert_eq!(about["setup"]["listen"], "0.0.0.0:8730");
    let database = about["storage"]["parts"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["name"] == "database")
        .cloned()
        .unwrap_or_default();
    assert!(database["bytes"].as_u64().unwrap_or(0) > 0, "{about}");
    assert!(
        about["conversion"]["encoders"]["h264"].is_string(),
        "{about}"
    );
    assert!(about["addresses"]["server_id"].is_string());
    assert!(about["addresses"]["remote_enabled"].is_boolean());
}

#[tokio::test]
async fn jobs_name_what_plays() {
    use lithium_server::playback::decide::{Decision, Method as Play};

    let media = tempfile::tempdir().unwrap();
    std::fs::create_dir(media.path().join("Heat (1995)")).unwrap();
    let file = media.path().join("Heat (1995)/Heat (1995).mkv");
    std::fs::write(&file, b"x").unwrap();
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let library = create_library(&app, &owner, "movies", media.path()).await;
    state
        .scanner
        .wait_idle(library["id"].as_i64().unwrap())
        .await;
    let (file_id, item_id): (i64, i64) = sqlx::query_as("SELECT id, item_id FROM media_files")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let (user_id, user, session, device): (i64, String, i64, String) = sqlx::query_as(
        "SELECT u.id, u.display_name, s.id, s.name FROM sessions s JOIN users u ON u.id = s.user_id
         ORDER BY s.id DESC LIMIT 1",
    )
    .fetch_one(&state.db)
    .await
    .unwrap();

    // Someone plays Heat; the file still needs its media info.
    let direct = Decision {
        method: Play::Direct,
        video: None,
        audio: None,
        burn_subtitle: None,
        burn_text: None,
        progressive: false,
        equalizer: None,
        reasons: vec![],
    };
    let path = file.to_string_lossy();
    let playback = state
        .transcoder
        .start((user_id, session), file_id, &file, &path, &direct, 0.0)
        .await
        .unwrap();
    lithium_server::analysis::spawn(state.clone());

    let mut jobs = Value::Null;
    for _ in 0..100 {
        jobs = json(call(&app, Method::GET, "/api/v1/activity", Some(&owner), None).await).await;
        if jobs["jobs"]
            .as_array()
            .unwrap()
            .iter()
            .any(|j| j["id"] == "analysis")
        {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    let analysis = jobs["jobs"]
        .as_array()
        .unwrap()
        .iter()
        .find(|j| j["id"] == "analysis")
        .expect("analysis listed");
    assert_eq!(analysis["state"], "waiting");
    assert_eq!(
        analysis["behind"],
        format!("{user} is done playing Heat").as_str()
    );
    let playing = &jobs["playing"];
    assert_eq!(playing.as_array().unwrap().len(), 1, "{playing}");
    assert_eq!(playing[0]["user"], user.as_str());
    assert_eq!(playing[0]["title"], "Heat");
    assert_eq!(playing[0]["item_id"], item_id);
    assert_eq!(playing[0]["device"], device.as_str());
    assert_eq!(playing[0]["how"], "direct");

    // Once it ends, nothing is listed as playing.
    assert!(state.transcoder.stop(&playback.id));
    let jobs = json(call(&app, Method::GET, "/api/v1/activity", Some(&owner), None).await).await;
    assert_eq!(jobs["playing"], json!([]));
}
