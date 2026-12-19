use crate::common;

use std::path::Path;
use std::time::Duration;

use axum::Router;
use axum::http::Method;
use common::{call, json, setup_owner};
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};
use tempfile::TempDir;

struct Fixture {
    state: AppState,
    app: Router,
    token: String,
    _data: TempDir,
}

async fn fixture() -> Fixture {
    let (state, data) = common::state().await;
    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;
    Fixture {
        state,
        app,
        token,
        _data: data,
    }
}

impl Fixture {
    /// Creates a library and waits for its first scan.
    async fn library(&self, kind: &str, folders: &[&Path]) -> i64 {
        let body = json!({ "name": kind, "kind": kind, "folders": folders });
        let response = call(
            &self.app,
            Method::POST,
            "/api/v1/libraries",
            Some(&self.token),
            Some(body),
        )
        .await;
        let id = json(response).await["id"].as_i64().unwrap();
        self.state.scanner.wait_idle(id).await;
        id
    }

    async fn get(&self, uri: &str) -> Value {
        json(call(&self.app, Method::GET, uri, Some(&self.token), None).await).await
    }

    async fn top(&self, library: i64) -> Vec<Value> {
        self.get(&format!("/api/v1/libraries/{library}/items?limit=500"))
            .await["items"]
            .as_array()
            .unwrap()
            .clone()
    }

    async fn children(&self, item: &Value) -> Vec<Value> {
        self.get(&format!("/api/v1/items/{}/children", item["id"]))
            .await
            .as_array()
            .unwrap()
            .clone()
    }
}

fn touch(root: &Path, rel: &str) {
    let path = root.join(rel);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, "").unwrap();
}

fn titles(items: &[Value]) -> Vec<String> {
    items
        .iter()
        .map(|i| i["title"].as_str().unwrap().to_owned())
        .collect()
}

#[tokio::test]
async fn movies_are_indexed_with_versions() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    touch(media.path(), "The.Matrix.1999.1080p.BluRay.x264-GROUP.mkv");
    touch(media.path(), "Up (2009)/Up (2009) 1080p.mkv");
    touch(media.path(), "Up (2009)/Up (2009) 2160p.mkv");
    touch(media.path(), "Inception (2010)/movie.mkv");
    touch(media.path(), "Inception (2010)/movie.nfo");
    touch(media.path(), "Inception (2010)/cover.jpg");
    touch(media.path(), ".DS_Store");
    touch(media.path(), ".hidden/Secret (2000).mkv");
    let id = f.library("movies", &[media.path()]).await;

    let movies = f.top(id).await;
    assert_eq!(titles(&movies), ["Inception", "The Matrix", "Up"]);
    assert_eq!(movies[1]["year"], 1999);
    let up = f.get(&format!("/api/v1/items/{}", movies[2]["id"])).await;
    let files: Vec<&str> = up["files"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| f["file_name"].as_str().unwrap())
        .collect();
    assert_eq!(files, ["Up (2009) 1080p.mkv", "Up (2009) 2160p.mkv"]);
    assert!(
        !up.to_string().contains(media.path().to_str().unwrap()),
        "server paths must not leak"
    );
}

#[tokio::test]
async fn shows_are_indexed_as_show_season_episode() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    touch(
        media.path(),
        "Breaking Bad/Season 1/Breaking Bad - S01E03 - ...And the Bag's in the River.mkv",
    );
    touch(
        media.path(),
        "Breaking Bad/Season 1/Breaking Bad - S01E01.mkv",
    );
    touch(
        media.path(),
        "Breaking Bad/Season 2/Breaking.Bad.S02E01.mkv",
    );
    touch(media.path(), "The Office (US)/Season 2/S02E01.mkv");
    touch(media.path(), "The Office (US)/Specials/S00E02.mkv");
    touch(media.path(), "Unknown/Season 1/Pilot.mkv");
    let id = f.library("shows", &[media.path()]).await;

    let shows = f.top(id).await;
    assert_eq!(titles(&shows), ["Breaking Bad", "The Office (US)"]);
    let seasons = f.children(&shows[0]).await;
    assert_eq!(titles(&seasons), ["Season 1", "Season 2"]);
    let episodes = f.children(&seasons[0]).await;
    let numbers: Vec<i64> = episodes
        .iter()
        .map(|e| e["index_number"].as_i64().unwrap())
        .collect();
    assert_eq!(numbers, [1, 3]);
    let office = f.children(&shows[1]).await;
    assert_eq!(titles(&office), ["Specials", "Season 2"]);

    let report = f.state.scanner.scan(id).await.unwrap();
    assert_eq!(report.unrecognized, 1);
}

#[tokio::test]
async fn music_is_indexed_from_tags_and_folders() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    touch(media.path(), "Air/Moon Safari (1998)/02 - Sexy Boy.mp3");
    write_tagged_mp3(&media.path().join("dl/track01.mp3"));
    let id = f.library("music", &[media.path()]).await;

    let artists = f.top(id).await;
    assert_eq!(titles(&artists), ["Air", "Daft Punk"]);
    let albums = f.children(&artists[1]).await;
    assert_eq!(titles(&albums), ["Discovery"]);
    assert_eq!(albums[0]["year"], 2001);
    let tracks = f.children(&albums[0]).await;
    assert_eq!(titles(&tracks), ["One More Time"]);
    assert_eq!(tracks[0]["index_number"], 1);

    let air_albums = f.children(&artists[0]).await;
    assert_eq!(titles(&air_albums), ["Moon Safari"]);
    let air_tracks = f.children(&air_albums[0]).await;
    assert_eq!(titles(&air_tracks), ["Sexy Boy"]);
    assert_eq!(air_tracks[0]["index_number"], 2);
}

#[tokio::test]
async fn music_genres_come_from_the_files_tags() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    write_tagged_mp3(&media.path().join("dl/track01.mp3"));
    let id = f.library("music", &[media.path()]).await;
    // Read in the background: one pass here.
    lithium_server::library::genres::pass(&f.state)
        .await
        .unwrap();
    let (track, album): (String, String) = sqlx::query_as(
        "SELECT t.genres, a.genres FROM items t JOIN items a ON a.id = t.parent_id WHERE t.kind = 'track' AND t.library_id = ?",
    )
    .bind(id)
    .fetch_one(&f.state.db)
    .await
    .unwrap();
    assert_eq!(track, r#"["Electronic","House"]"#);
    assert_eq!(album, track, "an album without genres takes its tracks'");
    let pending: i64 = sqlx::query_scalar("SELECT count(*) FROM items WHERE genre_pending != 0")
        .fetch_one(&f.state.db)
        .await
        .unwrap();
    assert_eq!(pending, 0);
    let genres = f.get("/api/v1/music/genres").await;
    assert_eq!(
        genres,
        json!([{ "genre": "Electronic", "tracks": 1 }, { "genre": "House", "tracks": 1 }])
    );
}

#[tokio::test]
async fn a_track_lists_its_albums_and_artists_genres_for_the_equalizer() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    write_tagged_mp3(&media.path().join("dl/track01.mp3"));
    f.library("music", &[media.path()]).await;
    for (kind, genres) in [
        ("track", r#"["New Wave"]"#),
        ("album", r#"["electro","House"]"#),
        ("artist", r#"["dance-pop","house"]"#),
    ] {
        sqlx::query("UPDATE items SET genres = ? WHERE kind = ?")
            .bind(genres)
            .bind(kind)
            .execute(&f.state.db)
            .await
            .unwrap();
    }
    let track: i64 = sqlx::query_scalar("SELECT id FROM items WHERE kind = 'track'")
        .fetch_one(&f.state.db)
        .await
        .unwrap();
    let detail = f.get(&format!("/api/v1/items/{track}")).await;
    assert_eq!(
        detail["genres"],
        json!(["New Wave"]),
        "its own stay as they are"
    );
    assert_eq!(
        detail["family_genres"],
        json!(["electro", "House", "dance-pop"])
    );
    let artist: i64 = sqlx::query_scalar("SELECT id FROM items WHERE kind = 'artist'")
        .fetch_one(&f.state.db)
        .await
        .unwrap();
    assert_eq!(
        f.get(&format!("/api/v1/items/{artist}")).await["family_genres"],
        json!([])
    );
}

#[tokio::test]
async fn a_played_tracks_genre_is_read_at_once() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    write_tagged_mp3(&media.path().join("dl/track01.mp3"));
    f.library("music", &[media.path()]).await;
    let track: i64 = sqlx::query_scalar("SELECT id FROM items WHERE kind = 'track'")
        .fetch_one(&f.state.db)
        .await
        .unwrap();
    lithium_server::library::genres::read_now(&f.state, vec![track]);
    for _ in 0..50 {
        let pending: i64 = sqlx::query_scalar("SELECT genre_pending FROM items WHERE id = ?")
            .bind(track)
            .fetch_one(&f.state.db)
            .await
            .unwrap();
        if pending == 0 {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    let genres: String = sqlx::query_scalar("SELECT genres FROM items WHERE id = ?")
        .bind(track)
        .fetch_one(&f.state.db)
        .await
        .unwrap();
    assert_eq!(genres, r#"["Electronic","House"]"#);
}

/// A few silent MPEG-1 Layer III frames with ID3v2 tags.
fn write_tagged_mp3(path: &Path) {
    use lofty::config::WriteOptions;
    use lofty::prelude::{Accessor, ItemKey, TagExt};
    use lofty::tag::{Tag, TagType};

    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mut frame = vec![0u8; 417]; // 128 kbit/s, 44.1 kHz
    frame[..4].copy_from_slice(&[0xFF, 0xFB, 0x90, 0x64]);
    std::fs::write(path, frame.repeat(20)).unwrap();

    let mut tag = Tag::new(TagType::Id3v2);
    tag.set_artist("Daft Punk feat. Romanthony".into());
    tag.insert_text(ItemKey::AlbumArtist, "Daft Punk".into());
    tag.set_album("Discovery".into());
    tag.set_title("One More Time".into());
    tag.set_track(1);
    tag.insert_text(ItemKey::RecordingDate, "2001".into());
    tag.set_genre("Electronic; House".into());
    tag.save_to_path(path, WriteOptions::default()).unwrap();
}

#[tokio::test]
async fn other_videos_use_cleaned_file_names() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    touch(media.path(), "Holidays/2019_beach_day.mp4");
    let id = f.library("other", &[media.path()]).await;
    assert_eq!(titles(&f.top(id).await), ["2019 beach day"]);
}

#[tokio::test]
async fn rescans_are_incremental_and_clean_up() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    touch(media.path(), "Lost/Season 1/Lost.S01E01.mkv");
    touch(media.path(), "Lost/Season 2/Lost.S02E01.mkv");
    touch(media.path(), "Fargo/Season 1/Fargo.S01E01.mkv");
    let id = f.library("shows", &[media.path()]).await;

    let report = f.state.scanner.scan(id).await.unwrap();
    assert_eq!((report.added, report.updated, report.removed), (0, 0, 0));

    std::fs::write(
        media.path().join("Lost/Season 2/Lost.S02E01.mkv"),
        "now bigger",
    )
    .unwrap();
    std::fs::remove_file(media.path().join("Fargo/Season 1/Fargo.S01E01.mkv")).unwrap();
    std::fs::remove_file(media.path().join("Lost/Season 1/Lost.S01E01.mkv")).unwrap();
    let report = f.state.scanner.scan(id).await.unwrap();
    assert_eq!((report.added, report.updated, report.removed), (0, 1, 2));

    let shows = f.top(id).await;
    assert_eq!(titles(&shows), ["Lost"], "Fargo had no episodes left");
    assert_eq!(
        titles(&f.children(&shows[0]).await),
        ["Season 2"],
        "Season 1 had no episodes left"
    );
}

#[tokio::test]
async fn unavailable_folder_keeps_its_items() {
    let f = fixture().await;
    let share = tempfile::tempdir().unwrap();
    let local = tempfile::tempdir().unwrap();
    touch(share.path(), "Heat (1995).mkv");
    touch(local.path(), "Up (2009).mkv");
    let id = f.library("movies", &[share.path(), local.path()]).await;
    assert_eq!(f.top(id).await.len(), 2);

    // Simulate an unmounted share: the folder disappears.
    let unmounted = share.path().with_extension("unmounted");
    std::fs::rename(share.path(), &unmounted).unwrap();
    touch(local.path(), "Alien (1979).mkv");
    let report = f.state.scanner.scan(id).await.unwrap();
    std::fs::rename(&unmounted, share.path()).unwrap();

    assert_eq!(report.removed, 0);
    assert_eq!(report.added, 1, "other folders are still scanned");
    assert_eq!(titles(&f.top(id).await), ["Alien", "Heat", "Up"]);
    let library = f.get(&format!("/api/v1/libraries/{id}")).await;
    let error = library["last_scan_error"].as_str().unwrap();
    assert!(error.contains(share.path().to_str().unwrap()), "{error}");
}

#[tokio::test]
async fn concurrent_requests_coalesce() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    touch(media.path(), "Up (2009).mkv");
    let id = f.library("movies", &[media.path()]).await;

    for _ in 0..10 {
        f.state.scanner.request(id);
    }
    assert!(f.state.scanner.is_scanning(id));
    f.state.scanner.wait_idle(id).await;
    assert_eq!(f.top(id).await.len(), 1);
}

#[tokio::test]
async fn scan_events_are_published() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    touch(media.path(), "Up (2009).mkv");
    let id = f.library("movies", &[media.path()]).await;

    let mut events = f.state.events.subscribe();
    f.state.scanner.scan(id).await.unwrap();
    // The scan's own events (the Jobs page's `activity` ones come and go between them).
    let mut next = async || loop {
        let event: Value = serde_json::from_str(&events.recv().await.unwrap()).unwrap();
        if event["type"] == "library.scan" {
            break event;
        }
    };
    let started = next().await;
    let progress = next().await;
    let finished = next().await;
    assert_eq!(
        started["data"],
        json!({ "library_id": id, "state": "started" })
    );
    // Nothing changed: the one file counts as processed straight away.
    assert_eq!(
        progress["data"],
        json!({ "library_id": id, "state": "progress", "found": 1, "processed": 1 })
    );
    assert_eq!(finished["type"], "library.scan");
    assert_eq!(finished["data"]["state"], "finished");
    assert_eq!(finished["data"]["added"], 0);
}

#[tokio::test]
async fn watcher_picks_up_new_files() {
    let f = fixture().await;
    f.state.scanner.start().await.unwrap();
    let media = tempfile::tempdir().unwrap();
    let id = f.library("movies", &[media.path()]).await;
    assert!(f.top(id).await.is_empty());

    touch(media.path(), "Alien (1979).mkv");
    for _ in 0..100 {
        if !f.top(id).await.is_empty() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    panic!("new file was not indexed within 20 s");
}

#[tokio::test]
async fn browsing_sorts_searches_and_pages() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    for name in [
        "The Matrix (1999)",
        "Alien (1979)",
        "Zodiac (2007)",
        "The Matrix Reloaded (2003)",
    ] {
        touch(media.path(), &format!("{name}.mkv"));
    }
    let id = f.library("movies", &[media.path()]).await;

    assert_eq!(
        titles(&f.top(id).await),
        ["Alien", "The Matrix", "The Matrix Reloaded", "Zodiac"]
    );
    let found = f
        .get(&format!("/api/v1/libraries/{id}/items?q=MATRIX"))
        .await;
    assert_eq!(found["total"], 2);
    let page = f
        .get(&format!("/api/v1/libraries/{id}/items?limit=2&offset=2"))
        .await;
    assert_eq!(
        titles(page["items"].as_array().unwrap()),
        ["The Matrix Reloaded", "Zodiac"]
    );
    assert_eq!(page["total"], 4);

    let bad = call(
        &f.app,
        Method::GET,
        &format!("/api/v1/libraries/{id}/items?limit=x"),
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(bad.status(), 400);
    let missing = call(
        &f.app,
        Method::GET,
        "/api/v1/items/99999",
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(missing.status(), 404);
}

#[tokio::test]
async fn first_scan_reports_progress_up_to_the_total() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    for n in 0..450 {
        touch(media.path(), &format!("Movie {n} (2001).mkv"));
    }
    let body = json!({ "name": "Big", "kind": "movies", "folders": [media.path()] });
    let mut events = f.state.events.subscribe();
    call(
        &f.app,
        Method::POST,
        "/api/v1/libraries",
        Some(&f.token),
        Some(body),
    )
    .await;
    let mut processed = Vec::new();
    loop {
        let event: Value = serde_json::from_str(&events.recv().await.unwrap()).unwrap();
        match event["data"]["state"].as_str() {
            Some("progress") => {
                assert_eq!(event["data"]["found"], 450);
                processed.push(event["data"]["processed"].as_u64().unwrap());
            }
            Some("finished") => break,
            _ => {}
        }
    }
    assert_eq!(processed, [0, 200, 400, 450]);
}

/// Timings on a real tree: `LITHIUM_BENCH_DIR=<shows folder> cargo nextest run --run-ignored only bench_scans`.
#[tokio::test]
#[ignore = "benchmark; needs LITHIUM_BENCH_DIR"]
async fn bench_scans() {
    let dir = std::env::var("LITHIUM_BENCH_DIR").expect("LITHIUM_BENCH_DIR");
    let f = fixture().await;
    let started = std::time::Instant::now();
    let id = f.library("shows", &[Path::new(&dir)]).await;
    println!("first scan: {:?}", started.elapsed());
    let started = std::time::Instant::now();
    f.state.scanner.scan(id).await.unwrap();
    println!("unchanged deep rescan: {:?}", started.elapsed());
    let started = std::time::Instant::now();
    f.state
        .scanner
        .scan_with(id, lithium_server::library::scan::Mode::Quick)
        .await
        .unwrap();
    println!("unchanged quick rescan: {:?}", started.elapsed());
}

#[tokio::test]
async fn quick_scans_list_only_changed_folders() {
    use lithium_server::library::scan::Mode;
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    touch(media.path(), "Lost/Season 1/Lost.S01E01.mkv");
    touch(media.path(), "Lost/Season 2/Lost.S02E01.mkv");
    touch(media.path(), "Fargo/Season 1/Fargo.S01E01.mkv");
    let id = f.library("shows", &[media.path()]).await;
    let quick = || f.state.scanner.scan_with(id, Mode::Quick);

    // Nothing changed: no folder is listed, nothing is lost.
    let report = quick().await.unwrap();
    assert_eq!((report.added, report.updated, report.removed), (0, 0, 0));

    // A file added deep inside, one removed, a folder renamed.
    touch(media.path(), "Lost/Season 2/Lost.S02E02.mkv");
    std::fs::remove_file(media.path().join("Lost/Season 1/Lost.S01E01.mkv")).unwrap();
    std::fs::rename(
        media.path().join("Fargo"),
        media.path().join("Fargo (2014)"),
    )
    .unwrap();
    let report = quick().await.unwrap();
    assert_eq!((report.added, report.removed), (2, 2), "{report:?}");
    // The renamed folder's episode is indexed again under its new path (the year isn't in the name).
    assert_eq!(titles(&f.top(id).await), ["Fargo", "Lost"]);

    // A file edited in place doesn't change its folder's date: only a deep scan sees it.
    std::fs::write(
        media.path().join("Lost/Season 2/Lost.S02E01.mkv"),
        "now bigger",
    )
    .unwrap();
    assert_eq!(quick().await.unwrap().updated, 0);
    assert_eq!(f.state.scanner.scan(id).await.unwrap().updated, 1);
}

#[cfg(unix)]
#[tokio::test]
async fn quick_scans_keep_items_of_unreadable_folders() {
    use lithium_server::library::scan::Mode;
    use std::os::unix::fs::PermissionsExt;
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    touch(media.path(), "Lost/Season 1/Lost.S01E01.mkv");
    touch(media.path(), "Lost/Season 2/Lost.S02E01.mkv");
    let id = f.library("shows", &[media.path()]).await;

    let locked = media.path().join("Lost/Season 1");
    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();
    // Its parent changes, so the locked folder is reached and can't be read.
    touch(media.path(), "Lost/notes.txt");
    let report = f.state.scanner.scan_with(id, Mode::Quick).await;
    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(report.unwrap().removed, 0);
}

#[tokio::test]
async fn targeted_scans_index_only_their_folders() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    touch(media.path(), "Lost/Season 1/Lost.S01E01.mkv");
    let id = f.library("shows", &[media.path()]).await;

    // A finished download lands in a new show folder; something else changed meanwhile.
    touch(media.path(), "Fargo/Season 1/Fargo.S01E01.mkv");
    touch(media.path(), "Lost/Season 1/Lost.S01E02.mkv");
    let report = f
        .state
        .scanner
        .scan_dirs(id, vec![media.path().join("Fargo/Season 1")])
        .await
        .unwrap();
    assert_eq!((report.added, report.removed), (1, 0), "{report:?}");
    assert_eq!(titles(&f.top(id).await), ["Fargo", "Lost"]);

    // The rest is found by the next quick scan.
    f.state.scanner.request(id);
    f.state.scanner.wait_idle(id).await;
    let lost = f
        .top(id)
        .await
        .into_iter()
        .find(|s| s["title"] == "Lost")
        .unwrap();
    let season = f.children(&lost).await.remove(0);
    assert_eq!(f.children(&season).await.len(), 2);
}

#[tokio::test]
async fn a_show_named_two_ways_is_one_show_and_older_duplicates_merge() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    touch(
        media.path(),
        "Bluey/Season 1/Bluey.S01.E01.VFF.1080p.WEBRIP.H264.mp4",
    );
    touch(
        media.path(),
        "Bluey/Season 3/Bluey.2018.S03E01.MULTi.1080p.WEB.H264-FW.mkv",
    );
    touch(
        media.path(),
        "Dexter/Dexter/Dexter Saison1/1x01 - Pilote.avi",
    );
    touch(
        media.path(),
        "Dexter/Dexter/Dexter Saison3/3x01 - Nickel Chrome.avi",
    );
    let id = f.library("shows", &[media.path()]).await;
    let shows = f.top(id).await;
    assert_eq!(
        titles(&shows),
        ["Bluey", "Dexter"],
        "a new scan makes one of each"
    );
    assert_eq!(
        titles(&f.children(&shows[1]).await),
        ["Season 1", "Season 3"]
    );

    // A library scanned before this: Bluey's season 3 under "Bluey 2018", watched, rated and in a playlist.
    let db = &f.state.db;
    let bluey = shows[0]["id"].as_i64().unwrap();
    let season3: i64 =
        sqlx::query_scalar("SELECT id FROM items WHERE parent_id = ? AND match_key = '3'")
            .bind(bluey)
            .fetch_one(db)
            .await
            .unwrap();
    let old: i64 = sqlx::query_scalar(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at, metadata_status)
         VALUES (?, 'show', 'Bluey', 'bluey', 'bluey 2018', '2020-01-01T00:00:00Z', 'pending') RETURNING id",
    )
    .bind(id)
    .fetch_one(db)
    .await
    .unwrap();
    sqlx::query("UPDATE items SET parent_id = ? WHERE id = ?")
        .bind(old)
        .bind(season3)
        .execute(db)
        .await
        .unwrap();
    let episode: i64 = sqlx::query_scalar("SELECT id FROM items WHERE parent_id = ?")
        .bind(season3)
        .fetch_one(db)
        .await
        .unwrap();
    let mark = call(
        &f.app,
        Method::PUT,
        &format!("/api/v1/items/{episode}/watched"),
        Some(&f.token),
        None,
    )
    .await;
    assert!(mark.status().is_success());
    sqlx::query(
        "INSERT INTO user_ratings (user_id, item_id, rating, rated_at)
         SELECT id, ?, 8, '2026-01-01T00:00:00Z' FROM users",
    )
    .bind(old)
    .execute(db)
    .await
    .unwrap();
    assert_eq!(titles(&f.top(id).await), ["Bluey", "Bluey", "Dexter"]);

    let report = f.state.scanner.scan(id).await.unwrap();
    assert_eq!(report.added, 0);
    let shows = f.top(id).await;
    assert_eq!(
        titles(&shows),
        ["Bluey", "Dexter"],
        "the duplicate is merged"
    );
    let bluey = &shows[0];
    assert_eq!(titles(&f.children(bluey).await), ["Season 1", "Season 3"]);
    assert_eq!(
        bluey["unwatched_count"], 1,
        "the watched episode stays watched"
    );
    let rated: i64 = sqlx::query_scalar("SELECT count(*) FROM user_ratings WHERE item_id = ?")
        .bind(bluey["id"].as_i64())
        .fetch_one(db)
        .await
        .unwrap();
    assert_eq!(rated, 1, "the rating follows");
    let added: String = sqlx::query_scalar("SELECT added_at FROM items WHERE id = ?")
        .bind(bluey["id"].as_i64())
        .fetch_one(db)
        .await
        .unwrap();
    assert!(added.starts_with("2020"), "the earliest added date stays");
}

#[tokio::test]
async fn an_artist_tagged_with_a_guest_joins_the_artist() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    touch(
        media.path(),
        "Celine Dion/Falling into You/01 - It's All Coming Back.mp3",
    );
    touch(
        media.path(),
        "Céline Dion/D'eux/01 - Pour que tu m'aimes encore.mp3",
    );
    touch(media.path(), "The Fugees/The Score/01 - Ready or Not.mp3");
    touch(
        media.path(),
        "Fugees/Blunted on Reality/01 - Nappy Heads.mp3",
    );
    let id = f.library("music", &[media.path()]).await;
    let artists = f.top(id).await;
    assert_eq!(
        artists.len(),
        2,
        "accents and a leading The don't split an artist: {:?}",
        titles(&artists)
    );

    // Artists a scan keeps apart by their tags, matched to the same MusicBrainz artist.
    for (folder, title, mbid) in [
        ("Pentatonix", "Pentatonix", "mb-ptx"),
        ("Pentatonix & Lang Lang", "Pentatonix", "mb-ptx"),
        ("Ronson, Mark", "Mark Ronson", "mb-ronson"),
        ("Mark Ronson", "Mark Ronson", "mb-ronson"),
        ("Pink Floyd", "Pink Floyd", "mb-floyd"),
        // A wrong match keeps its own row.
        ("Pink", "Pink Floyd", "mb-floyd"),
    ] {
        touch(
            media.path(),
            &format!("{folder}/{folder} album/01 - Song.mp3"),
        );
        f.state.scanner.scan(id).await.unwrap();
        sqlx::query(
            "UPDATE items SET title = ?, metadata_status = 'matched', external_ids = json_object('musicbrainz', ?)
              WHERE kind = 'artist' AND match_key = ?",
        )
        .bind(title)
        .bind(mbid)
        .bind(lithium_server::library::parse::artist_key(folder))
        .execute(&f.state.db)
        .await
        .unwrap();
    }
    f.state.scanner.scan(id).await.unwrap();
    // An unmatched artist keeps the spelling met first, which depends on the file system's order.
    let mut names: Vec<String> = titles(&f.top(id).await)
        .iter()
        .map(|t| lithium_server::library::parse::artist_key(t))
        .collect();
    names.sort();
    assert_eq!(
        names,
        [
            "celine dion",
            "fugees",
            "mark ronson",
            "pentatonix",
            "pink floyd",
            "pink floyd"
        ]
    );
    let pentatonix = f
        .top(id)
        .await
        .into_iter()
        .find(|a| a["title"] == "Pentatonix")
        .unwrap();
    assert_eq!(
        f.children(&pentatonix).await.len(),
        2,
        "its albums move with it"
    );
}
