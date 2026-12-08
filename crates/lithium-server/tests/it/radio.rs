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
        radio_browser: base.clone(),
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
    assert!(json(uploaded).await["poster_url"].is_string());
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
