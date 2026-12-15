use crate::common;

use axum::http::{Method, StatusCode};
use common::{call, create_user, json, setup_owner};
use lithium_server::build_router;
use serde_json::{Value, json};

/// A fake station directory (Radio Browser's API) and stations on one port: `/live` streams
/// audio, `/list.pls` names it, `/logo.png` is a logo, anything else is a 404.
async fn fake_radio() -> String {
    use axum::extract::Query;
    use axum::http::header::CONTENT_TYPE;
    use axum::response::IntoResponse;
    use std::collections::HashMap;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let record = |base: &str, uuid: &str, name: &str| {
        json!({ "stationuuid": uuid, "name": name, "url": format!("{base}/list.pls"),
                "url_resolved": format!("{base}/live"), "homepage": "https://jazz.example",
                "favicon": format!("{base}/logo.png"), "tags": "jazz,smooth jazz",
                "country": "France", "codec": "MP3", "bitrate": 128 })
    };
    let (search_base, uuid_base) = (base.clone(), base.clone());
    let search = move |Query(q): Query<HashMap<String, String>>| {
        let base = search_base.clone();
        async move {
            assert_eq!(q.get("hidebroken").map(String::as_str), Some("true"));
            axum::Json(match q.get("name").map(String::as_str) {
                Some("jazz") => json!([record(&base, "u-jazz", "Jazz FM")]),
                _ => json!([]),
            })
        }
    };
    let by_uuid = move |Query(q): Query<HashMap<String, String>>| {
        let base = uuid_base.clone();
        async move {
            axum::Json(match q.get("uuids").map(String::as_str) {
                Some("u-jazz") => json!([record(&base, "u-jazz", "Jazz FM")]),
                _ => json!([]),
            })
        }
    };
    let pls = format!("[playlist]\nFile1={base}/live\nTitle1=Live\n");
    let app = axum::Router::new()
        .route("/json/stations/search", axum::routing::get(search))
        .route("/json/stations/byuuid", axum::routing::get(by_uuid))
        .route(
            "/live",
            axum::routing::get(|| async { ([(CONTENT_TYPE, "audio/mpeg")], vec![0u8; 1024]) }),
        )
        .route(
            "/list.pls",
            axum::routing::get(move || async move {
                ([(CONTENT_TYPE, "audio/x-scpls")], pls).into_response()
            }),
        )
        .route(
            "/page",
            axum::routing::get(|| async { ([(CONTENT_TYPE, "text/html")], "<html></html>") }),
        )
        .route(
            "/logo.png",
            axum::routing::get(|| async { ([(CONTENT_TYPE, "image/png")], PNG.to_vec()) }),
        );
    tokio::spawn(axum::serve(listener, app).into_future());
    base
}

/// A 1×1 PNG.
const PNG: &[u8] = &[
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
    0x89, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0xf8, 0xff, 0xff, 0x3f,
    0x00, 0x05, 0xfe, 0x02, 0xfe, 0xa7, 0x35, 0x81, 0x84, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
    0x44, 0xae, 0x42, 0x60, 0x82,
];

#[tokio::test]
async fn radio_library_stations_from_the_directory_or_by_hand() {
    let base = fake_radio().await;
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
        lrclib_api: offline,
        trakt_api: "http://127.0.0.1:9".into(),
        simkl_api: "http://127.0.0.1:9".into(),
        letterboxd: "http://127.0.0.1:9".into(),
        radio_browser: base.clone(),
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
    let send = |method: Method, uri: String, token: String, body: Option<Value>| {
        let app = app.clone();
        async move { call(&app, method, &uri, Some(&token), body).await }
    };

    // A radio library has no folders, and isn't scanned.
    let with_folder = send(
        Method::POST,
        "/api/v1/libraries".into(),
        owner.clone(),
        Some(json!({ "name": "Radio", "kind": "radio", "folders": ["/tmp"] })),
    )
    .await;
    assert_eq!(with_folder.status(), StatusCode::BAD_REQUEST);
    let created = send(
        Method::POST,
        "/api/v1/libraries".into(),
        owner.clone(),
        Some(json!({ "name": "Radio", "kind": "radio", "folders": [] })),
    )
    .await;
    assert_eq!(created.status(), StatusCode::CREATED);
    let library = json(created).await["id"].as_i64().unwrap();
    let scan = send(
        Method::POST,
        format!("/api/v1/libraries/{library}/scan"),
        owner.clone(),
        None,
    )
    .await;
    assert_eq!(scan.status(), StatusCode::CONFLICT);

    // The directory's search.
    let found = json(
        send(
            Method::GET,
            "/api/v1/radio/search?q=jazz".into(),
            owner.clone(),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(found[0]["directory_id"], "u-jazz");
    assert_eq!(found[0]["url"], format!("{base}/live"));
    assert_eq!(found[0]["genres"], json!(["jazz", "smooth jazz"]));

    // Added from the directory, with its logo kept; twice is refused.
    let stations = format!("/api/v1/libraries/{library}/stations");
    let added = send(
        Method::POST,
        stations.clone(),
        owner.clone(),
        Some(json!({ "directory_id": "u-jazz" })),
    )
    .await;
    assert_eq!(added.status(), StatusCode::CREATED);
    let jazz = json(added).await;
    assert_eq!(jazz["kind"], "station");
    assert_eq!(jazz["title"], "Jazz FM");
    assert_eq!(jazz["stream_url"], format!("{base}/live"));
    assert_eq!(jazz["directory_id"], "u-jazz");
    assert_eq!(jazz["country"], "France");
    assert_eq!(jazz["bitrate"], 128_000);
    assert!(jazz["poster_url"].is_string(), "{jazz}");
    let again = send(
        Method::POST,
        stations.clone(),
        owner.clone(),
        Some(json!({ "directory_id": "u-jazz" })),
    )
    .await;
    assert_eq!(again.status(), StatusCode::CONFLICT);

    // By hand: a playlist URL is kept as the stream it names; a web page or nothing is refused.
    let by_hand = |name: &str, url: String| json!({ "name": name, "url": url, "genres": ["talk"] });
    let page = send(
        Method::POST,
        stations.clone(),
        owner.clone(),
        Some(by_hand("Page", format!("{base}/page"))),
    )
    .await;
    assert_eq!(page.status(), StatusCode::BAD_REQUEST);
    assert_eq!(json(page).await["detail"], "This station can't be reached");
    let gone = send(
        Method::POST,
        stations.clone(),
        owner.clone(),
        Some(by_hand("Gone", format!("{base}/nothing"))),
    )
    .await;
    assert_eq!(gone.status(), StatusCode::BAD_REQUEST);
    let script = send(
        Method::POST,
        stations.clone(),
        owner.clone(),
        Some(by_hand("Script", "javascript:alert(1)".into())),
    )
    .await;
    assert_eq!(script.status(), StatusCode::BAD_REQUEST);
    // The same stream as Jazz FM, through its playlist.
    let same = send(
        Method::POST,
        stations.clone(),
        owner.clone(),
        Some(by_hand("Copy", format!("{base}/list.pls"))),
    )
    .await;
    assert_eq!(same.status(), StatusCode::CONFLICT);
    let other = send(
        Method::POST,
        stations.clone(),
        owner.clone(),
        Some(by_hand("Talk", format!("{base}/live?talk"))),
    )
    .await;
    assert_eq!(other.status(), StatusCode::CREATED);
    let talk = json(other).await;
    assert_eq!(talk["genres"], json!(["talk"]));
    assert!(talk["directory_id"].is_null());

    // Edited, then removed.
    let talk_id = talk["id"].as_i64().unwrap();
    let renamed = send(
        Method::PATCH,
        format!("/api/v1/stations/{talk_id}"),
        owner.clone(),
        Some(json!({ "name": "Talk Radio", "homepage": "https://talk.example" })),
    )
    .await;
    assert_eq!(renamed.status(), StatusCode::OK);
    let renamed = json(renamed).await;
    assert_eq!(renamed["title"], "Talk Radio");
    assert_eq!(renamed["homepage"], "https://talk.example");

    // Someone with the library listens, but can't search or change stations.
    let (sam_id, sam) = create_user(&app, &owner, "sam", "user").await;
    sqlx::query("INSERT INTO library_access (library_id, user_id) VALUES (?, ?)")
        .bind(library)
        .bind(sam_id)
        .execute(&state.db)
        .await
        .unwrap();
    let listed = json(
        send(
            Method::GET,
            format!("/api/v1/libraries/{library}/items"),
            sam.clone(),
            None,
        )
        .await,
    )
    .await;
    let titles: Vec<&str> = listed["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["title"].as_str().unwrap())
        .collect();
    assert_eq!(titles, ["Jazz FM", "Talk Radio"]);
    for (method, uri, body) in [
        (Method::GET, "/api/v1/radio/search?q=jazz".to_owned(), None),
        (
            Method::POST,
            stations.clone(),
            Some(by_hand("Mine", format!("{base}/live?mine"))),
        ),
        (
            Method::PATCH,
            format!("/api/v1/stations/{talk_id}"),
            Some(json!({ "name": "Mine" })),
        ),
        (Method::DELETE, format!("/api/v1/stations/{talk_id}"), None),
    ] {
        let response = send(method, uri.clone(), sam.clone(), body).await;
        assert_eq!(response.status(), StatusCode::FORBIDDEN, "{uri}");
    }

    // Its country, set and cleared when editing.
    for (country, expected) in [("Switzerland", json!("Switzerland")), ("", Value::Null)] {
        let changed = send(
            Method::PATCH,
            format!("/api/v1/stations/{talk_id}"),
            owner.clone(),
            Some(json!({ "country": country })),
        )
        .await;
        assert_eq!(changed.status(), StatusCode::OK);
        assert_eq!(json(changed).await["country"], expected);
    }

    // An uploaded logo: shrunk to 512 px, kept as a PNG with its transparency, as the poster.
    let put_logo = |token: String, body: Vec<u8>| {
        let request = axum::http::Request::builder()
            .method(Method::PUT)
            .uri(format!("/api/v1/stations/{talk_id}/logo"))
            .header(axum::http::header::AUTHORIZATION, format!("Bearer {token}"))
            .header(axum::http::header::CONTENT_TYPE, "image/png")
            .body(axum::body::Body::from(body))
            .unwrap();
        tower::ServiceExt::oneshot(app.clone(), request)
    };
    let logo_png = |width: u32, height: u32| {
        let mut bytes = Vec::new();
        image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(
            width,
            height,
            image::Rgba([200, 30, 30, 0]),
        ))
        .write_to(
            &mut std::io::Cursor::new(&mut bytes),
            image::ImageFormat::Png,
        )
        .unwrap();
        bytes
    };
    // Square only: station tiles are.
    let not_square = put_logo(owner.clone(), logo_png(1000, 500)).await.unwrap();
    assert_eq!(not_square.status(), StatusCode::BAD_REQUEST);
    assert_eq!(
        json(not_square).await["detail"],
        "The logo must be square: this one is 1000 × 500 pixels"
    );
    let square = logo_png(1000, 1000);
    assert_eq!(
        put_logo(sam.clone(), square.clone())
            .await
            .unwrap()
            .status(),
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        put_logo(owner.clone(), b"not an image".to_vec())
            .await
            .unwrap()
            .status(),
        StatusCode::BAD_REQUEST
    );
    let uploaded = put_logo(owner.clone(), square).await.unwrap();
    assert_eq!(uploaded.status(), StatusCode::OK);
    let uploaded = json(uploaded).await;
    assert!(uploaded["poster_url"].is_string());
    // Its colours come from the logo, for the page's tint and the app's theme while it plays.
    assert!(uploaded["colors"]["background"].is_string(), "{uploaded}");
    let stored = data
        .path()
        .join("images")
        .join(talk_id.to_string())
        .join("station-logo.png");
    let logo = image::open(&stored).unwrap();
    assert_eq!((logo.width(), logo.height()), (512, 512));
    assert!(logo.color().has_alpha());
    let address: Option<String> =
        sqlx::query_scalar("SELECT logo_url FROM stations WHERE item_id = ?")
            .bind(talk_id)
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert_eq!(address, None);

    let removed = send(
        Method::DELETE,
        format!("/api/v1/stations/{talk_id}"),
        owner.clone(),
        None,
    )
    .await;
    assert_eq!(removed.status(), StatusCode::NO_CONTENT);
    let left = json(
        send(
            Method::GET,
            format!("/api/v1/libraries/{library}/items"),
            owner.clone(),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(left["items"].as_array().unwrap().len(), 1);
}

/// A music library made by hand (never scanned): artists, albums and tracks with genres, years
/// and MusicBrainz ids, a second library Robin can't see, a radio library, and Robin's plays.
struct Music {
    state: lithium_server::AppState,
    app: axum::Router,
    owner: String,
    robin: String,
    robin_id: i64,
    radio: i64,
    hidden: i64,
    /// Track ids by title.
    tracks: std::collections::HashMap<&'static str, i64>,
    albums: std::collections::HashMap<&'static str, i64>,
    _data: tempfile::TempDir,
}

/// Provider URLs all offline, but ListenBrainz at `listenbrainz`.
fn urls(listenbrainz: &str) -> lithium_server::metadata::ProviderUrls {
    let offline = "http://127.0.0.1:9".to_owned();
    lithium_server::metadata::ProviderUrls {
        tmdb_api: offline.clone(),
        tmdb_images: offline.clone(),
        tvmaze_api: offline.clone(),
        musicbrainz_api: offline.clone(),
        cover_art: offline.clone(),
        tvdb_api: offline.clone(),
        omdb_api: offline.clone(),
        opensubtitles_api: offline.clone(),
        listenbrainz_api: listenbrainz.to_owned(),
        lrclib_api: offline.clone(),
        trakt_api: "http://127.0.0.1:9".into(),
        simkl_api: "http://127.0.0.1:9".into(),
        letterboxd: "http://127.0.0.1:9".into(),
        radio_browser: offline,
        sonic_model: "http://127.0.0.1:9".into(),
        hugging_face: "http://127.0.0.1:9".into(),
        lastfm_api: "http://127.0.0.1:9".into(),
        lastfm_auth: "http://127.0.0.1:9".into(),
    }
}

async fn music(listenbrainz: &str) -> Music {
    let data = tempfile::tempdir().unwrap();
    let state = lithium_server::AppState::open_with(data.path(), urls(listenbrainz))
        .await
        .unwrap();
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (robin_id, robin) = create_user(&app, &owner, "robin", "user").await;
    let library = |name: &'static str| {
        let db = state.db.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO libraries (name, kind, created_at, last_scan_at)
                 VALUES (?, 'music', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z') RETURNING id",
            )
            .bind(name)
            .fetch_one(&db)
            .await
            .unwrap()
        }
    };
    let (shared, hidden) = (library("Music").await, library("Private").await);
    let created = call(
        &app,
        Method::POST,
        "/api/v1/libraries",
        Some(&owner),
        Some(json!({ "name": "Radio", "kind": "radio", "folders": [] })),
    )
    .await;
    let radio = json(created).await["id"].as_i64().unwrap();
    for library in [shared, radio] {
        sqlx::query("INSERT INTO library_access (library_id, user_id) VALUES (?, ?)")
            .bind(library)
            .bind(robin_id)
            .execute(&state.db)
            .await
            .unwrap();
    }
    let insert = |library: i64,
                  parent: Option<i64>,
                  kind: &'static str,
                  title: &'static str,
                  year: Option<i64>,
                  genre: Option<&'static str>,
                  mbid: Option<&'static str>| {
        let db = state.db.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO items (library_id, parent_id, kind, title, sort_title, match_key, year,
                     genres, external_ids, metadata_status, details_status, added_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, CASE WHEN ? IS NULL THEN '[]' ELSE json_array(?) END,
                     CASE WHEN ? IS NULL THEN '{}' ELSE json_object('musicbrainz', ?) END,
                     'local', 'none', '2026-01-01T00:00:00Z') RETURNING id",
            )
            .bind(library)
            .bind(parent)
            .bind(kind)
            .bind(title)
            .bind(title)
            .bind(format!("{kind}:{title}"))
            .bind(year)
            .bind(genre)
            .bind(genre)
            .bind(mbid)
            .bind(mbid)
            .fetch_one(&db)
            .await
            .unwrap()
        }
    };
    let mut tracks = std::collections::HashMap::new();
    let mut albums = std::collections::HashMap::new();
    #[allow(clippy::type_complexity)]
    let catalog: [(i64, &str, &str, &str, i64, &str, &[&str]); 5] = [
        (
            shared,
            "Daft Punk",
            "aaaaaaaa-0000-0000-0000-000000000001",
            "Discovery",
            2001,
            "House",
            &["a1", "a2", "a3", "a4"],
        ),
        (
            shared,
            "Justice",
            "bbbbbbbb-0000-0000-0000-000000000002",
            "Cross",
            2007,
            "House",
            &["b1", "b2", "b3"],
        ),
        (
            shared,
            "Muse",
            "cccccccc-0000-0000-0000-000000000003",
            "Origin",
            2001,
            "Rock",
            &["c1", "c2", "c3"],
        ),
        (
            shared,
            "Miles Davis",
            "dddddddd-0000-0000-0000-000000000004",
            "Kind of Blue",
            1959,
            "Jazz",
            &["d1", "d2"],
        ),
        (
            hidden,
            "Secret",
            "eeeeeeee-0000-0000-0000-000000000005",
            "Hidden",
            2001,
            "House",
            &["e1", "e2"],
        ),
    ];
    for (library, artist, mbid, album, year, genre, titles) in catalog {
        let artist = insert(
            library,
            None,
            "artist",
            leak(artist),
            None,
            None,
            Some(leak(mbid)),
        )
        .await;
        let album_id = insert(
            library,
            Some(artist),
            "album",
            leak(album),
            Some(year),
            Some(leak(genre)),
            None,
        )
        .await;
        albums.insert(leak(album), album_id);
        for title in titles {
            let id = insert(
                library,
                Some(album_id),
                "track",
                leak(title),
                None,
                None,
                None,
            )
            .await;
            tracks.insert(leak(title), id);
        }
    }
    Music {
        state,
        app,
        owner,
        robin,
        robin_id,
        radio,
        hidden,
        tracks,
        albums,
        _data: data,
    }
}

fn leak(text: &str) -> &'static str {
    Box::leak(text.to_owned().into_boxed_str())
}

impl Music {
    /// `POST /radio/next` as `token`: the status, and the tracks' (title, artist).
    async fn next(
        &self,
        token: &str,
        source: Value,
        exclude: &[i64],
    ) -> (StatusCode, Vec<(String, String)>) {
        let response = call(
            &self.app,
            Method::POST,
            "/api/v1/radio/next",
            Some(token),
            Some(json!({ "source": source, "exclude": exclude })),
        )
        .await;
        let status = response.status();
        if status != StatusCode::OK {
            return (status, Vec::new());
        }
        let tracks = json(response)
            .await
            .as_array()
            .unwrap()
            .iter()
            .map(|t| {
                (
                    t["title"].as_str().unwrap().to_owned(),
                    t["artist"].as_str().unwrap_or_default().to_owned(),
                )
            })
            .collect();
        (status, tracks)
    }

    async fn sql(&self, sql: &str) {
        sqlx::query(sqlx::AssertSqlSafe(sql))
            .execute(&self.state.db)
            .await
            .unwrap();
    }

    /// Robin played `title` `count` times, last `days_ago`.
    async fn played(&self, title: &str, count: i64, days_ago: i64) {
        sqlx::query(
            "INSERT INTO user_item_state (user_id, item_id, watched, play_count, last_played_at)
             VALUES (?, ?, 1, ?, datetime('now', ?))",
        )
        .bind(self.robin_id)
        .bind(self.tracks[title])
        .bind(count)
        .bind(format!("-{days_ago} days"))
        .execute(&self.state.db)
        .await
        .unwrap();
    }
}

fn titles(tracks: &[(String, String)]) -> std::collections::BTreeSet<&str> {
    tracks.iter().map(|(t, _)| t.as_str()).collect()
}
fn artists(tracks: &[(String, String)]) -> std::collections::BTreeSet<&str> {
    tracks.iter().map(|(_, a)| a.as_str()).collect()
}

#[tokio::test]
async fn radio_sources_and_rules_are_checked() {
    let m = music("http://127.0.0.1:9").await;
    for source in [
        json!({}),
        json!({ "seed": m.tracks["a1"], "suggested": "new" }),
        json!({ "rules": { "discovery": 101 } }),
        json!({ "rules": { "year_from": 2000, "year_to": 1990 } }),
        json!({ "rules": { "min_own_rating": 12 } }),
        json!({ "seed": 999_999 }),
    ] {
        let (status, _) = m.next(&m.robin, source.clone(), &[]).await;
        assert!(
            status == StatusCode::BAD_REQUEST || status == StatusCode::NOT_FOUND,
            "{source}: {status}"
        );
    }
    let (status, _) = m
        .next(&m.robin, json!({ "suggested": "nothing" }), &[])
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    // A seed Robin can't see is missing.
    let (status, _) = m
        .next(&m.robin, json!({ "seed": m.tracks["e1"] }), &[])
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn radio_filters_exclude_spacing_and_access() {
    let m = music("http://127.0.0.1:9").await;
    let house = json!({ "rules": { "genres": ["house"] } });
    // Genres (any case), only what the listener may see.
    let (_, owner) = m.next(&m.owner, house.clone(), &[]).await;
    assert_eq!(artists(&owner), ["Daft Punk", "Justice", "Secret"].into());
    let (_, robin) = m.next(&m.robin, house.clone(), &[]).await;
    assert_eq!(robin.len(), 7);
    assert_eq!(artists(&robin), ["Daft Punk", "Justice"].into());
    let (_, hidden) = m
        .next(
            &m.robin,
            json!({ "rules": { "libraries": [m.hidden] } }),
            &[],
        )
        .await;
    assert!(hidden.is_empty());
    // Years.
    let (_, years) = m
        .next(
            &m.robin,
            json!({ "rules": { "year_from": 2000, "year_to": 2002 } }),
            &[],
        )
        .await;
    assert_eq!(artists(&years), ["Daft Punk", "Muse"].into());

    // Excluded tracks stay out while others match, then come back.
    let excluded: Vec<i64> = ["a1", "a2", "a3", "a4", "b2", "b3"]
        .iter()
        .map(|t| m.tracks[t])
        .collect();
    let (_, after) = m.next(&m.robin, house.clone(), &excluded).await;
    assert_eq!(after.len(), 7);
    assert_eq!(after[0].0, "b1");

    // Artists apart: never the last one played first, and three artists in a row.
    let everything = json!({ "rules": {} });
    for _ in 0..10 {
        let (_, picks) = m
            .next(&m.robin, everything.clone(), &[m.tracks["a1"]])
            .await;
        assert_eq!(picks.len(), 10);
        assert_ne!(picks[0].1, "Daft Punk");
        assert_eq!(artists(&picks[..3]).len(), 3, "{picks:?}");
    }

    // Played: never, and not lately (played before, not in 90 days).
    m.played("a1", 5, 200).await;
    m.played("a2", 3, 1).await;
    let (_, never) = m
        .next(
            &m.robin,
            json!({ "rules": { "genres": ["House"], "played": "never" } }),
            &[],
        )
        .await;
    assert_eq!(titles(&never), ["a3", "a4", "b1", "b2", "b3"].into());
    let (_, lately) = m
        .next(
            &m.robin,
            json!({ "rules": { "played": "not_lately" } }),
            &[],
        )
        .await;
    assert_eq!(titles(&lately), ["a1"].into());

    // Favorites (an album counts for its tracks) and own ratings.
    m.sql(&format!(
        "INSERT INTO playlists (owner_id, name, kind, created_at, updated_at)
         VALUES ({}, 'Favorites', 'favorites', datetime('now'), datetime('now'))",
        m.robin_id
    ))
    .await;
    m.sql(&format!(
        "INSERT INTO playlist_items (playlist_id, item_id, position, added_at)
         SELECT id, {}, 0, datetime('now') FROM playlists WHERE kind = 'favorites'",
        m.albums["Kind of Blue"]
    ))
    .await;
    let (_, favorites) = m
        .next(
            &m.robin,
            json!({ "rules": { "favorites_only": true } }),
            &[],
        )
        .await;
    assert_eq!(titles(&favorites), ["d1", "d2"].into());
    m.sql(&format!(
        "INSERT INTO user_ratings (user_id, item_id, rating, rated_at) VALUES ({}, {}, 9, datetime('now'))",
        m.robin_id, m.tracks["c2"]
    ))
    .await;
    let (_, rated) = m
        .next(&m.robin, json!({ "rules": { "min_own_rating": 8 } }), &[])
        .await;
    assert_eq!(titles(&rated), ["c2"].into());
}

#[tokio::test]
async fn the_dial_goes_from_familiar_to_new() {
    let m = music("http://127.0.0.1:9").await;
    // a1 and a2: played a lot, favorites and rated 10.
    for title in ["a1", "a2"] {
        m.played(title, 10, 1).await;
        m.sql(&format!(
            "INSERT INTO user_ratings (user_id, item_id, rating, rated_at) VALUES ({}, {}, 10, datetime('now'))",
            m.robin_id, m.tracks[title]
        ))
        .await;
    }
    m.sql(&format!(
        "INSERT INTO playlists (owner_id, name, kind, created_at, updated_at)
         VALUES ({}, 'Favorites', 'favorites', datetime('now'), datetime('now'))",
        m.robin_id
    ))
    .await;
    m.sql(&format!(
        "INSERT INTO playlist_items (playlist_id, item_id, position, added_at)
         SELECT p.id, i.id, 0, datetime('now') FROM playlists p, items i
         WHERE p.kind = 'favorites' AND i.id IN ({}, {})",
        m.tracks["a1"], m.tracks["a2"]
    ))
    .await;
    let first_played = |discovery: i64| {
        let m = &m;
        async move {
            let mut count = 0;
            for _ in 0..40 {
                let (_, picks) = m
                    .next(
                        &m.robin,
                        json!({ "rules": { "genres": ["House"], "discovery": discovery } }),
                        &[],
                    )
                    .await;
                if ["a1", "a2"].contains(&picks[0].0.as_str()) {
                    count += 1;
                }
            }
            count
        }
    };
    let familiar = first_played(0).await;
    let new = first_played(100).await;
    assert!(
        familiar > 24,
        "familiar: {familiar} of 40 start with a played track"
    );
    assert!(new < 12, "new: {new} of 40 start with a played track");
}

/// A fake ListenBrainz: Justice is like Daft Punk; it counts its answers.
async fn fake_listenbrainz(asked: std::sync::Arc<std::sync::atomic::AtomicUsize>) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let app = axum::Router::new().route(
        "/1/lb-radio/artist/{mbid}",
        axum::routing::get(move |axum::extract::Path(mbid): axum::extract::Path<String>| {
            let asked = asked.clone();
            async move {
                asked.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                axum::Json(if mbid == "aaaaaaaa-0000-0000-0000-000000000001" {
                    json!({ "bbbbbbbb-0000-0000-0000-000000000002": [
                        { "similar_artist_mbid": "bbbbbbbb-0000-0000-0000-000000000002", "total_listen_count": 10 }] })
                } else {
                    json!({})
                })
            }
        }),
    );
    tokio::spawn(axum::serve(listener, app).into_future());
    base
}

#[tokio::test]
async fn seeds_use_genres_and_years_offline_and_similar_artists_online() {
    // Offline: the album's artist, and House within 5 years of 2001 (not Justice's 2007).
    let m = music("http://127.0.0.1:9").await;
    let album = json!({ "seed": m.albums["Discovery"] });
    let (_, offline) = m.next(&m.owner, album.clone(), &[]).await;
    assert_eq!(artists(&offline), ["Daft Punk", "Secret"].into());
    let (_, robin) = m.next(&m.robin, album, &[]).await;
    assert_eq!(artists(&robin), ["Daft Punk"].into());
    let (status, _) = m
        .next(&m.robin, json!({ "seed": m.tracks["c1"] }), &[])
        .await;
    assert_eq!(status, StatusCode::OK);

    // Online: ListenBrainz's similar artists join, asked once and kept.
    let asked = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let m = music(&fake_listenbrainz(asked.clone()).await).await;
    let track = json!({ "seed": m.tracks["a2"] });
    let (_, online) = m.next(&m.robin, track.clone(), &[]).await;
    assert_eq!(artists(&online), ["Daft Punk", "Justice"].into());
    m.next(&m.robin, track, &[]).await;
    assert_eq!(asked.load(std::sync::atomic::Ordering::SeqCst), 1);
}

#[tokio::test]
async fn suggested_radios_follow_play_history() {
    let m = music("http://127.0.0.1:9").await;
    let suggested = |token: String| {
        let app = m.app.clone();
        async move {
            json(
                call(
                    &app,
                    Method::GET,
                    "/api/v1/radio/suggested",
                    Some(&token),
                    None,
                )
                .await,
            )
            .await
        }
    };
    // What radios can be made of: the genres of the music Robin sees.
    let genres = json(
        call(
            &m.app,
            Method::GET,
            "/api/v1/radio/genres",
            Some(&m.robin),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(genres, json!(["House", "Rock", "Jazz"]));
    // Before any play: the library's commonest genres first.
    let first = suggested(m.robin.clone()).await;
    let keys: Vec<&str> = first
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["key"].as_str().unwrap())
        .collect();
    assert_eq!(keys[0], "genre:House");
    assert!(keys.contains(&"new"));
    assert!(!keys.contains(&"rediscover") && !keys.contains(&"favorites"));

    // Rock played most, long ago: Rock first, Rediscover, and the 2000s.
    m.played("c1", 20, 120).await;
    m.played("c2", 5, 120).await;
    let later = suggested(m.robin.clone()).await;
    let keys: Vec<&str> = later
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["key"].as_str().unwrap())
        .collect();
    assert_eq!(keys[0], "genre:Rock");
    assert!(keys.contains(&"rediscover") && keys.contains(&"decade:2000"));
    let rock = &later[0];
    assert_eq!(rock["title"], "Rock");
    assert_eq!(rock["cover_ids"], json!([m.albums["Origin"]]));
    assert!(rock["colors"].is_null(), "Origin has no colours yet");
    m.sql(&format!(
        r##"UPDATE items SET colors = '{{"background":"#102030","accent":"#c08040","text":"#ffffff"}}' WHERE id = {}"##,
        m.albums["Origin"]
    ))
    .await;
    let coloured = suggested(m.robin.clone()).await;
    assert_eq!(coloured[0]["colors"]["accent"], "#c08040");
    let (_, played) = m
        .next(&m.robin, json!({ "suggested": "genre:Rock" }), &[])
        .await;
    assert_eq!(artists(&played), ["Muse"].into());
}

#[tokio::test]
async fn radios_are_made_by_admins_with_a_mosaic() {
    let m = music("http://127.0.0.1:9").await;
    // Discovery has a cover: the mosaic uses it.
    let cover = m._data.path().join("discovery.jpg");
    image::RgbImage::from_pixel(64, 64, image::Rgb([200, 40, 40]))
        .save(&cover)
        .unwrap();
    sqlx::query("UPDATE items SET local_poster = ? WHERE id = ?")
        .bind(cover.to_string_lossy().into_owned())
        .bind(m.albums["Discovery"])
        .execute(&m.state.db)
        .await
        .unwrap();
    let body = json!({ "name": " House ", "rules": { "genres": ["House"], "discovery": 60 } });
    let mixes = format!("/api/v1/libraries/{}/mixes", m.radio);
    let refused = call(
        &m.app,
        Method::POST,
        &mixes,
        Some(&m.robin),
        Some(body.clone()),
    )
    .await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);
    let elsewhere = call(
        &m.app,
        Method::POST,
        &format!("/api/v1/libraries/{}/mixes", m.hidden),
        Some(&m.owner),
        Some(body.clone()),
    )
    .await;
    assert_eq!(elsewhere.status(), StatusCode::BAD_REQUEST);
    let bad = call(
        &m.app,
        Method::POST,
        &mixes,
        Some(&m.owner),
        Some(json!({ "name": "x", "rules": { "discovery": -1 } })),
    )
    .await;
    assert_eq!(bad.status(), StatusCode::BAD_REQUEST);

    let created = call(&m.app, Method::POST, &mixes, Some(&m.owner), Some(body)).await;
    assert_eq!(created.status(), StatusCode::CREATED);
    let mix = json(created).await;
    let id = mix["id"].as_i64().unwrap();
    assert_eq!(
        (mix["kind"].as_str(), mix["title"].as_str()),
        (Some("mix"), Some("House"))
    );
    assert_eq!(mix["mix_rules"]["discovery"], 60);
    assert_eq!(mix["genres"], json!(["House"]));
    let poster = mix["poster_url"].as_str().expect("a mosaic poster");
    assert!(
        mix["colors"]["background"].is_string(),
        "the mosaic's colours: {mix}"
    );
    let image = call(&m.app, Method::GET, poster, Some(&m.robin), None).await;
    assert_eq!(image.status(), StatusCode::OK);
    let bytes = common::text_bytes(image).await;
    let mosaic = image::load_from_memory(&bytes).unwrap();
    assert_eq!((mosaic.width(), mosaic.height()), (512, 512));

    // Robin sees and plays it (without what she can't see), but can't change it.
    let listed = json(
        call(
            &m.app,
            Method::GET,
            &format!("/api/v1/libraries/{}/items", m.radio),
            Some(&m.robin),
            None,
        )
        .await,
    )
    .await;
    assert!(
        listed["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|i| i["id"] == id)
    );
    // The library counts its radios apart from its stations.
    let library = json(
        call(
            &m.app,
            Method::GET,
            &format!("/api/v1/libraries/{}", m.radio),
            Some(&m.robin),
            None,
        )
        .await,
    )
    .await;
    let stations: i64 =
        sqlx::query_scalar("SELECT count(*) FROM items WHERE library_id = ? AND kind = 'station'")
            .bind(m.radio)
            .fetch_one(&m.state.db)
            .await
            .unwrap();
    assert_eq!(
        (
            library["stats"]["item_count"].as_i64(),
            library["stats"]["mix_count"].as_i64()
        ),
        (Some(stations), Some(1))
    );
    let (_, played) = m.next(&m.robin, json!({ "mix": id }), &[]).await;
    assert_eq!(artists(&played), ["Daft Punk", "Justice"].into());
    let one = format!("/api/v1/mixes/{id}");
    for method in [Method::PATCH, Method::DELETE] {
        let response = call(
            &m.app,
            method,
            &one,
            Some(&m.robin),
            Some(json!({ "name": "Mine" })),
        )
        .await;
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
    }
    let renamed = call(
        &m.app,
        Method::PATCH,
        &one,
        Some(&m.owner),
        Some(json!({ "name": "Deep House", "rules": { "genres": ["Rock"] } })),
    )
    .await;
    assert_eq!(renamed.status(), StatusCode::OK);
    let renamed = json(renamed).await;
    assert_eq!(renamed["title"], "Deep House");
    assert_eq!(renamed["mix_rules"]["genres"], json!(["Rock"]));
    // No Rock album has a cover: the mosaic goes.
    assert!(renamed["poster_url"].is_null());
    assert!(renamed["colors"].is_null(), "no colours without a picture");
    let gone = call(&m.app, Method::DELETE, &one, Some(&m.owner), None).await;
    assert_eq!(gone.status(), StatusCode::NO_CONTENT);
    let (status, _) = m.next(&m.robin, json!({ "mix": id }), &[]).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

/// A unit-ish vector along `axes` (axis, weight).
fn sound(axes: &[(usize, f32)]) -> Vec<f32> {
    let mut v = vec![0f32; lithium_server::sonic::DIM];
    for (axis, weight) in axes {
        v[*axis] += weight;
    }
    v
}

#[tokio::test]
async fn songs_artists_radios_and_paths_by_sound() {
    let m = music("http://127.0.0.1:9").await;
    let get = |uri: String| {
        let (app, robin) = (m.app.clone(), m.robin.clone());
        async move { json(call(&app, Method::GET, &uri, Some(&robin), None).await).await }
    };
    let a1 = m.tracks["a1"];
    // Not listened to yet: nothing sounds like it, and the radio plays as a seed radio.
    let before = get(format!("/api/v1/items/{a1}/sounds-like")).await;
    assert_eq!(before["analyzed"], false);
    let (status, seeded) = m.next(&m.robin, json!({ "sound": a1 }), &[]).await;
    assert_eq!(status, StatusCode::OK);
    assert!(!seeded.is_empty());

    // Daft Punk and Justice sound alike (and the hidden Secret like Daft Punk), Muse and Miles Davis apart.
    let voices: [(&str, Vec<f32>); 14] = [
        ("a1", sound(&[(0, 1.0), (10, 0.1)])),
        ("a2", sound(&[(0, 1.0), (11, 0.1)])),
        ("a3", sound(&[(0, 1.0), (12, 0.1)])),
        ("a4", sound(&[(0, 1.0), (13, 0.1)])),
        ("b1", sound(&[(0, 1.0), (1, 0.5)])),
        ("b2", sound(&[(0, 1.0), (1, 0.6)])),
        ("b3", sound(&[(0, 1.0), (1, 0.7)])),
        ("c1", sound(&[(5, 1.0)])),
        ("c2", sound(&[(5, 1.0), (6, 0.1)])),
        ("c3", sound(&[(5, 1.0), (7, 0.1)])),
        ("d1", sound(&[(9, 1.0)])),
        ("d2", sound(&[(9, 1.0), (0, 0.5)])),
        ("e1", sound(&[(0, 1.0)])),
        ("e2", sound(&[(0, 1.0), (14, 0.05)])),
    ];
    for (title, v) in &voices {
        lithium_server::sonic::store(&m.state, m.tracks[title], v)
            .await
            .unwrap();
    }

    step_sounds_like(&get, a1).await;

    // A radio by sound plays what sounds like Daft Punk: Daft Punk and Justice, never the hidden songs.
    for _ in 0..5 {
        let (status, tracks) = m.next(&m.robin, json!({ "sound": a1 }), &[a1]).await;
        assert_eq!(status, StatusCode::OK);
        assert!(!tracks.is_empty());
        assert!(
            artists(&tracks)
                .iter()
                .all(|a| ["Daft Punk", "Justice"].contains(a)),
            "{tracks:?}"
        );
    }

    // A path from Daft Punk to Miles Davis.
    let path = |from: i64, to: i64, steps: i64| {
        let (app, robin) = (m.app.clone(), m.robin.clone());
        async move {
            call(
                &app,
                Method::POST,
                "/api/v1/sonic/path",
                Some(&robin),
                Some(json!({ "from": from, "to": to, "steps": steps })),
            )
            .await
        }
    };
    let response = path(a1, m.tracks["d1"], 4).await;
    assert_eq!(response.status(), StatusCode::OK);
    let songs: Vec<String> = json(response)
        .await
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["title"].as_str().unwrap().to_owned())
        .collect();
    assert_eq!(songs.len(), 4);
    assert_eq!((songs[0].as_str(), songs[3].as_str()), ("a1", "d1"));
    assert!(songs.iter().all(|s| !s.starts_with('e')), "{songs:?}");
    assert_eq!(path(a1, a1, 4).await.status(), StatusCode::BAD_REQUEST);
    assert_eq!(
        path(a1, m.tracks["d1"], 2).await.status(),
        StatusCode::BAD_REQUEST
    );
    // A song added since, not listened to yet.
    let new: i64 = sqlx::query_scalar(
        "INSERT INTO items (library_id, parent_id, kind, title, sort_title, match_key, metadata_status, details_status, added_at)
         SELECT library_id, parent_id, 'track', 'd3', 'd3', 'track:d3', 'local', 'none', added_at FROM items WHERE id = ? RETURNING id",
    )
    .bind(m.tracks["d2"])
    .fetch_one(&m.state.db)
    .await
    .unwrap();
    assert_eq!(path(a1, new, 4).await.status(), StatusCode::CONFLICT);
    // The hidden songs can't be asked for.
    assert_eq!(
        path(a1, m.tracks["e1"], 4).await.status(),
        StatusCode::NOT_FOUND
    );
}

async fn step_sounds_like<F, Fut>(get: &F, a1: i64)
where
    F: Fn(String) -> Fut,
    Fut: std::future::Future<Output = Value>,
{
    let like = get(format!("/api/v1/items/{a1}/sounds-like?limit=4")).await;
    assert_eq!(like["analyzed"], true);
    let tracks: Vec<&str> = like["tracks"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["title"].as_str().unwrap())
        .collect();
    // Its own songs aside (a track's own is itself), the closest come first; the hidden ones never.
    assert_eq!(tracks.len(), 4);
    assert!(
        !tracks.contains(&"a1") && tracks.iter().all(|t| !t.starts_with('e')),
        "{tracks:?}"
    );
    assert!(
        tracks.iter().take(3).all(|t| t.starts_with('a')),
        "{tracks:?}"
    );
    let artists: Vec<&str> = like["artists"]
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a["title"].as_str().unwrap())
        .collect();
    assert_eq!(artists.first(), Some(&"Justice"), "{artists:?}");
    assert!(
        !artists.contains(&"Daft Punk") && !artists.contains(&"Secret"),
        "{artists:?}"
    );
}
