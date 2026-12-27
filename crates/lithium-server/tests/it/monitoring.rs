use crate::common;

use std::collections::HashMap;

use axum::Router;
use axum::extract::{Path, Query};
use axum::http::{Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use common::{call, create_user, json, setup_owner};
use lithium_server::acquire::torrents::{Engine, EngineOptions};
use lithium_server::metadata::{ProviderUrls, set_setting};
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};
use tempfile::TempDir;

type Q = Query<HashMap<String, String>>;

const GB: i64 = 1_000_000_000;

/// One small `.torrent` per release letter, with its info hash (nobody seeds them, so downloads stay queued).
static TORRENTS: tokio::sync::OnceCell<HashMap<char, (Vec<u8>, String)>> =
    tokio::sync::OnceCell::const_new();

async fn torrents() -> &'static HashMap<char, (Vec<u8>, String)> {
    TORRENTS
        .get_or_init(|| async {
            let dir = tempfile::tempdir().unwrap();
            let spawner = librqbit::spawn_utils::BlockingSpawner::new(2);
            let mut out = HashMap::new();
            for c in "abcdefg1237".chars() {
                let file = dir.path().join(format!("{c}.mkv"));
                std::fs::write(&file, c.to_string().repeat(1000)).unwrap();
                let options = librqbit::CreateTorrentOptions {
                    name: None,
                    trackers: vec![],
                    piece_length: None,
                };
                let bytes = librqbit::create_torrent(&file, options, &spawner)
                    .await
                    .unwrap()
                    .as_bytes()
                    .unwrap()
                    .to_vec();
                let hash = librqbit::torrent_from_bytes(&bytes)
                    .unwrap()
                    .info_hash
                    .as_string();
                out.insert(c, (bytes, hash));
            }
            out
        })
        .await
}

fn hash(c: char) -> String {
    TORRENTS.get().expect("fixture made the torrents")[&c]
        .1
        .clone()
}

/// A Torznab feed: (title, release letter, size), each linking to its `.torrent`.
fn feed(base: &str, items: &[(&str, char, i64)]) -> String {
    let items: String = items
        .iter()
        .map(|(title, c, size)| {
            let h = hash(*c);
            format!(
                r#"<item><title>{title}</title><guid>guid-{c}</guid><link>{base}/torrent/{c}</link><size>{size}</size>
<torznab:attr name="seeders" value="20"/><torznab:attr name="infohash" value="{h}"/></item>"#
            )
        })
        .collect();
    format!(
        r#"<rss xmlns:torznab="http://torznab.com/schemas/2015/feed"><channel>{items}</channel></rss>"#
    )
}

async fn torrent_file(Path(c): Path<char>) -> Response {
    torrents().await[&c].0.clone().into_response()
}

async fn torznab(
    axum::extract::State(base): axum::extract::State<String>,
    Query(q): Q,
) -> Response {
    let feed = |items: &[(&str, char, i64)]| feed(&base, items);
    let body = match (q.get("t").map(String::as_str), q.get("season"), q.get("ep")) {
        (Some("caps"), _, _) => r#"<caps><searching><search available="yes" supportedParams="q"/>
<movie-search available="yes" supportedParams="q,imdbid"/><tv-search available="yes" supportedParams="q,season,ep,tvdbid"/></searching></caps>"#.to_owned(),
        (Some("movie"), _, _) => feed(&[
            ("The.Matrix.1999.720p.HDTV.x264-OLD", 'a', 4 * GB),
            ("The.Matrix.1999.1080p.BluRay.x264-GRP", 'b', 8 * GB),
            ("The.Matrix.Reloaded.2003.1080p.BluRay.x264-GRP", 'c', 8 * GB),
            ("The.Matrx.1999.1080p.WEB-DL.x264-TYPO", 'g', 6 * GB),
        ]),
        (Some("search"), _, _) if q.get("cat").map(String::as_str) == Some("3000") => feed(&[
            ("Sia - 1000 Forms of Fear (2014) [MP3 320]", 'a', 150_000_000),
            ("Sia - 1000 Forms of Fear (2014) [FLAC]", 'b', 450_000_000),
            ("Other Artist - 1000 Forms of Fear (2014) [FLAC 24bit]", 'c', 900_000_000),
        ]),
        (Some("tvsearch"), Some(_), None) => feed(&[("Breaking.Bad.S01.1080p.BluRay.x264-PACK", 'd', 10 * GB)]),
        (Some("tvsearch"), Some(_), Some(ep)) => {
            let c = char::from_digit(ep.parse().unwrap(), 10).unwrap();
            feed(&[(&format!("Breaking.Bad.S01E0{ep}.1080p.WEB-DL.x264-GRP"), c, 2 * GB)])
        }
        // Recent releases (RSS).
        _ => feed(&[
            ("The.Matrix.1999.1080p.WEB-DL.x264-RSS", 'e', 6 * GB),
            ("The.Matrix.Reloaded.2003.1080p.WEB-DL.x264-RSS", 'f', 6 * GB),
            ("Some.Other.Movie.2020.1080p.WEB-DL.x264-RSS", '7', 6 * GB),
        ]),
    };
    (
        [(axum::http::header::CONTENT_TYPE, "application/rss+xml")],
        body,
    )
        .into_response()
}

fn sia_album() -> Value {
    json!({ "id": "rg-sia", "title": "1000 Forms of Fear", "first-release-date": "2014-07-04", "score": 100,
            "artist-credit": [{ "name": "Sia", "joinphrase": "" }] })
}

/// `YYYY-MM-DD` of today plus `days` (UTC), without a date crate (Howard Hinnant's civil date).
fn day_from_today(days: i64) -> String {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64;
    let z = now / 86_400 + days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

/// ListenBrainz fresh releases: an album that's wanted, a new one, and a single (left out).
async fn lb_fresh(Query(q): Q) -> Response {
    assert_eq!(
        q.get("future").map(String::as_str),
        Some("true"),
        "the window reaches the future"
    );
    axum::Json(json!({ "payload": { "releases": [
        { "release_date": day_from_today(2), "release_group_mbid": "rg-sia", "release_name": "1000 Forms of Fear", "artist_credit_name": "Sia", "release_group_primary_type": "Album" },
        { "release_date": day_from_today(3), "release_group_mbid": "rg-new", "release_name": "New Album", "artist_credit_name": "Air", "caa_release_mbid": "rel-1", "release_group_primary_type": "Album" },
        { "release_date": day_from_today(1), "release_group_mbid": "rg-single", "release_name": "A Single", "artist_credit_name": "Air", "release_group_primary_type": "Single" }
    ] } }))
    .into_response()
}

/// An album of Sia's out tomorrow: a monitored artist's new release.
fn sia_next() -> Value {
    json!({ "id": "rg-sia-next", "title": "Next", "first-release-date": day_from_today(1), "primary-type": "Album",
            "artist-credit": [{ "name": "Sia", "joinphrase": "" }] })
}

async fn mb_release_group(Query(q): Q) -> Response {
    // Browsing an artist's albums.
    if q.get("artist").map(String::as_str) == Some("a-sia") {
        return axum::Json(json!({ "release-groups": [sia_album(), sia_next()] })).into_response();
    }
    let query = q.get("query").cloned().unwrap_or_default();
    let groups = if query.contains("1000") && query.contains("primarytype:album") {
        json!([sia_album()])
    } else {
        json!([])
    };
    axum::Json(json!({ "release-groups": groups })).into_response()
}

fn sia() -> Value {
    json!({ "id": "a-sia", "name": "Sia", "score": 100, "disambiguation": "Australian singer" })
}

/// Searches for "A Perfect Circle" MusicBrainz answered: the server keeps answers.
static CIRCLE_SEARCHES: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

async fn mb_artist_search(Query(q): Q) -> Response {
    if q.get("query").is_some_and(|q| q.contains("Perfect Circle")) {
        CIRCLE_SEARCHES.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        return axum::Json(json!({ "artists": [{ "id": "078a9376-3c04-4280-b7d7-b20e158f345d", "name": "A Perfect Circle" }] })).into_response();
    }
    let found = if q.get("query").is_some_and(|q| q.contains("Sia")) {
        json!([sia()])
    } else {
        json!([])
    };
    axum::Json(json!({ "artists": found })).into_response()
}

async fn mb_artist(Path(id): Path<String>) -> Response {
    if id == "a-sia" {
        axum::Json(sia()).into_response()
    } else {
        StatusCode::NOT_FOUND.into_response()
    }
}

async fn mb_release_group_by_id(Path(id): Path<String>) -> Response {
    if id == "rg-sia" {
        axum::Json(sia_album()).into_response()
    } else if id == "rg-sia-next" {
        axum::Json(sia_next()).into_response()
    } else {
        StatusCode::NOT_FOUND.into_response()
    }
}

async fn tmdb_search(Query(q): Q) -> Response {
    let results = if q.get("query").is_some_and(|q| q.contains("Matrix")) {
        json!([{ "id": 603, "title": "The Matrix", "release_date": "1999-03-31", "overview": "Neo.", "poster_path": "/m.jpg" }])
    } else {
        json!([])
    };
    axum::Json(json!({ "results": results })).into_response()
}

async fn tmdb_movie(Path(id): Path<String>) -> Response {
    if id != "603" {
        return StatusCode::NOT_FOUND.into_response();
    }
    axum::Json(
        json!({ "id": 603, "title": "The Matrix", "release_date": "1999-03-31",
        "overview": "Neo.", "genres": [], "poster_path": "/m.jpg", "imdb_id": "tt0133093" }),
    )
    .into_response()
}

async fn tmdb_release_dates() -> Response {
    axum::Json(json!({ "results": [
        { "iso_3166_1": "US", "release_dates": [{ "type": 3, "release_date": "2099-03-31T00:00:00.000Z", "certification": "R" }] },
        { "iso_3166_1": "GB", "release_dates": [{ "type": 4, "release_date": "2099-06-01T00:00:00.000Z" }, { "type": 3, "release_date": "2099-03-20T00:00:00.000Z" }] },
    ] }))
    .into_response()
}

async fn tmdb_discover() -> Response {
    axum::Json(json!({ "results": [
        { "id": 603, "title": "The Matrix", "release_date": "2099-05-02", "genre_ids": [28], "poster_path": "/m.jpg" },
        { "id": 999, "title": "Quiet Drama", "release_date": "2099-05-03", "genre_ids": [18] },
    ] }))
    .into_response()
}

fn scheduled(
    show: i64,
    name: &str,
    season: i64,
    number: i64,
    weight: i64,
    network: Value,
    web: Value,
) -> Value {
    json!({ "season": season, "number": number, "name": format!("Episode {number}"), "airdate": "2099-05-10",
        "show": { "id": show, "name": name, "genres": ["Drama"], "weight": weight, "network": network, "webChannel": web } })
}

async fn tvmaze_schedule(Query(q): Q) -> Response {
    if q.get("date").map(String::as_str) != Some("2099-05-10")
        || q.get("country").map(String::as_str) != Some("US")
    {
        return axum::Json(json!([])).into_response();
    }
    axum::Json(json!([
        scheduled(
            169,
            "Breaking Bad",
            3,
            5,
            90,
            json!({ "name": "AMC" }),
            Value::Null
        ),
        scheduled(
            500,
            "New Show",
            1,
            1,
            10,
            json!({ "name": "HBO" }),
            Value::Null
        ),
        scheduled(
            169,
            "Breaking Bad",
            3,
            6,
            90,
            json!({ "name": "AMC" }),
            Value::Null
        ),
    ]))
    .into_response()
}

async fn tvmaze_schedule_web(Query(q): Q) -> Response {
    if q.get("date").map(String::as_str) != Some("2099-05-10") {
        return axum::Json(json!([])).into_response();
    }
    let mut episode = scheduled(
        600,
        "Streamer",
        2,
        1,
        50,
        Value::Null,
        json!({ "name": "Netflix" }),
    );
    let show = episode.as_object_mut().unwrap().remove("show").unwrap();
    episode["_embedded"] = json!({ "show": show });
    axum::Json(json!([episode])).into_response()
}

fn show_json() -> Value {
    json!({ "id": 169, "name": "Breaking Bad", "premiered": "2008-01-20", "summary": null, "genres": [],
        "image": null, "externals": { "thetvdb": 81189, "imdb": "tt0903747" } })
}

async fn tvmaze_search() -> Response {
    axum::Json(json!([{ "score": 0.9, "show": show_json() }])).into_response()
}

async fn tvmaze_show(Path(id): Path<String>) -> Response {
    if id != "169" {
        return StatusCode::NOT_FOUND.into_response();
    }
    axum::Json(show_json()).into_response()
}

async fn tvmaze_seasons() -> Response {
    axum::Json(json!([])).into_response()
}

async fn tvmaze_episodes() -> Response {
    axum::Json(json!([
        { "id": 1, "name": "Pilot", "season": 1, "number": 1, "airdate": "2008-01-20" },
        { "id": 2, "name": "Cat's in the Bag", "season": 1, "number": 2, "airdate": "2008-01-27" },
        { "id": 3, "name": "And the Bag's in the River", "season": 1, "number": 3, "airdate": "2008-02-10" },
        { "id": 4, "name": "Later", "season": 2, "number": 1, "airdate": "2999-01-01" },
    ]))
    .into_response()
}

async fn os_search(Query(q): Q) -> Response {
    let data = if q.get("languages").map(String::as_str) == Some("fr") {
        json!([{ "attributes": { "language": "fr", "download_count": 3, "moviehash_match": true, "release": "x", "files": [{ "file_id": 1 }] } }])
    } else {
        json!([])
    };
    axum::Json(json!({ "data": data })).into_response()
}

async fn os_download(axum::extract::State(base): axum::extract::State<String>) -> Response {
    axum::Json(json!({ "link": format!("{base}/os/file") })).into_response()
}

struct Fixture {
    app: Router,
    state: AppState,
    token: String,
    _data: TempDir,
    _media: TempDir,
    movies: i64,
    shows: i64,
    music: i64,
}

async fn fixture(tmdb_key: bool) -> Fixture {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    torrents().await;
    let mock = Router::new()
        .route("/t/api", get(torznab).with_state(base.clone()))
        .route("/torrent/{c}", get(torrent_file))
        .route("/tmdb/search/movie", get(tmdb_search))
        .route("/mb/release-group", get(mb_release_group))
        .route("/mb/release-group/{id}", get(mb_release_group_by_id))
        .route("/mb/artist", get(mb_artist_search))
        .route("/mb/artist/{id}", get(mb_artist))
        // Always busy, with no wait asked: the server's retries run out at once.
        .route("/mb/release", get(|| async { (StatusCode::SERVICE_UNAVAILABLE, [("retry-after", "0")]).into_response() }))
        .route("/tmdb/movie/{id}", get(tmdb_movie))
        .route("/tmdb/movie/{id}/release_dates", get(tmdb_release_dates))
        .route("/tmdb/discover/movie", get(tmdb_discover))
        .route("/tmdb/genre/movie/list", get(|| async { axum::Json(json!({ "genres": [{ "id": 28, "name": "Action" }, { "id": 18, "name": "Drama" }] })) }))
        .route("/lb/1/explore/fresh-releases/", get(lb_fresh))
        .route("/tvmaze/schedule", get(tvmaze_schedule))
        .route("/tvmaze/schedule/web", get(tvmaze_schedule_web))
        .route("/tvmaze/search/shows", get(tvmaze_search))
        .route("/tvmaze/shows/{id}", get(tvmaze_show))
        .route("/tvmaze/shows/{id}/seasons", get(tvmaze_seasons))
        .route("/tvmaze/shows/{id}/episodes", get(tvmaze_episodes))
        .route("/os/subtitles", get(os_search))
        .route(
            "/os/download",
            axum::routing::post(os_download).with_state(base.clone()),
        )
        .route(
            "/os/file",
            get(|| async { "1\n00:00:01,000 --> 00:00:02,000\nBonjour\n" }),
        );
    tokio::spawn(axum::serve(listener, mock).into_future());
    let offline = "http://127.0.0.1:9".to_owned();
    let urls = ProviderUrls {
        tmdb_api: format!("{base}/tmdb"),
        tmdb_images: format!("{base}/img"),
        tvmaze_api: format!("{base}/tvmaze"),
        musicbrainz_api: format!("{base}/mb"),
        cover_art: offline.clone(),
        tvdb_api: offline.clone(),
        omdb_api: offline,
        opensubtitles_api: format!("{base}/os"),
        listenbrainz_api: format!("{base}/lb"),
        lrclib_api: "http://127.0.0.1:9".into(),
        trakt_api: "http://127.0.0.1:9".into(),
        simkl_api: "http://127.0.0.1:9".into(),
        letterboxd: "http://127.0.0.1:9".into(),
        radio_browser: "http://127.0.0.1:9".into(),
        sonic_model: "http://127.0.0.1:9".into(),
        hugging_face: "http://127.0.0.1:9".into(),
        lastfm_api: "http://127.0.0.1:9".into(),
        lastfm_auth: "http://127.0.0.1:9".into(),
    };
    let data = tempfile::tempdir().unwrap();
    let mut state = AppState::open_with(data.path(), urls).await.unwrap();
    let port = std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();
    set_setting(&state.db, "torrent_port", Some(&port.to_string()))
        .await
        .unwrap();
    if tmdb_key {
        set_setting(&state.db, "tmdb_api_key", Some("key"))
            .await
            .unwrap();
    }
    state.torrents = Engine::new(
        state.db.clone(),
        state.events.clone(),
        data.path().to_path_buf(),
        EngineOptions {
            dht: false,
            trackers: false,
            upnp: false,
            initial_peers: vec![],
        },
    );
    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;
    let indexer = json!({ "name": "T", "kind": "torznab", "url": format!("{base}/t") });
    let response = call(
        &app,
        Method::POST,
        "/api/v1/indexers",
        Some(&token),
        Some(indexer),
    )
    .await;
    assert_eq!(response.status(), StatusCode::CREATED);
    let media = tempfile::tempdir().unwrap();
    let library = |kind: &'static str| {
        let app = app.clone();
        let token = token.clone();
        let folder = media.path().join(kind);
        std::fs::create_dir_all(&folder).unwrap();
        async move {
            let body = json!({ "name": kind, "kind": kind, "folders": [folder] });
            json(
                call(
                    &app,
                    Method::POST,
                    "/api/v1/libraries",
                    Some(&token),
                    Some(body),
                )
                .await,
            )
            .await["id"]
                .as_i64()
                .unwrap()
        }
    };
    // New libraries rename and replace upgrades; these tests keep release names unless they ask.
    let keep_names = |id: i64| {
        let (app, token) = (app.clone(), token.clone());
        async move {
            let body = json!({ "replace_upgrades": false });
            let uri = format!("/api/v1/libraries/{id}");
            assert_eq!(
                call(&app, Method::PATCH, &uri, Some(&token), Some(body))
                    .await
                    .status(),
                StatusCode::OK
            );
            id
        }
    };
    let library = |kind: &'static str| {
        let made = library(kind);
        async move { keep_names(made.await).await }
    };
    let movies = library("movies").await;
    let shows = library("shows").await;
    let music = library("music").await;
    state.scanner.wait_idle(movies).await;
    state.scanner.wait_idle(shows).await;
    state.scanner.wait_idle(music).await;
    Fixture {
        app,
        state,
        token,
        _data: data,
        _media: media,
        movies,
        shows,
        music,
    }
}

impl Fixture {
    async fn send(&self, method: Method, uri: &str, body: Option<Value>) -> (StatusCode, Value) {
        let response = call(&self.app, method, uri, Some(&self.token), body).await;
        let status = response.status();
        let text = common::text(response).await;
        (status, serde_json::from_str(&text).unwrap_or(Value::Null))
    }

    async fn add(&self, body: Value) -> (StatusCode, Value) {
        let (status, entry) = self.send(Method::POST, "/api/v1/wanted", Some(body)).await;
        self.state.monitor.wait_idle().await;
        (status, entry)
    }

    async fn wanted(&self, id: &Value) -> Value {
        self.send(Method::GET, &format!("/api/v1/wanted/{id}"), None)
            .await
            .1
    }

    async fn downloads(&self) -> Vec<Value> {
        let list = self.send(Method::GET, "/api/v1/downloads", None).await.1;
        list["downloads"].as_array().unwrap().clone()
    }

    /// A movie already in the library, as the scanner and metadata agent would have recorded it.
    async fn library_movie(&self, tmdb: &str, file: &str) {
        let db = &self.state.db;
        let folder: i64 = sqlx::query_scalar("SELECT id FROM library_folders WHERE library_id = ?")
            .bind(self.movies)
            .fetch_one(db)
            .await
            .unwrap();
        let item: i64 = sqlx::query_scalar(
            "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at, external_ids)
             VALUES (?, 'movie', 'The Matrix', 'matrix', 'the matrix', '2026-01-01', json_object('tmdb', ?)) RETURNING id",
        )
        .bind(self.movies)
        .bind(tmdb)
        .fetch_one(db)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO media_files (item_id, library_id, folder_id, path, size, modified_at, added_at)
             VALUES (?, ?, ?, ?, 1, 0, '2026-01-01')",
        )
        .bind(item)
        .bind(self.movies)
        .bind(folder)
        .bind(format!("/media/movies/{file}"))
        .execute(db)
        .await
        .unwrap();
    }
}

#[tokio::test]
async fn movies_are_upgraded_once_and_never_grab_the_same_release_twice() {
    let f = fixture(true).await;
    f.library_movie("603", "The.Matrix.1999.720p.HDTV.x264.mkv")
        .await;

    let (status, entry) = f
        .add(json!({ "library_id": f.movies, "kind": "movie", "provider_id": "603" }))
        .await;
    assert_eq!(status, StatusCode::CREATED, "{entry}");
    assert_eq!(entry["title"], "The Matrix");
    assert_eq!(entry["external_ids"]["imdb"], "tt0133093");
    // 720p is below the cutoff; the search the add starts runs in the background, so its grab may
    // already show
    assert!(
        entry["status"] == "upgradable" || entry["status"] == "downloading",
        "{entry}"
    );
    assert_eq!(entry["quality"], "hdtv-720p");

    // The 1080p Blu-ray is the only upgrade; the sequel is a different title.
    let downloads = f.downloads().await;
    assert_eq!(downloads.len(), 1, "{downloads:?}");
    assert_eq!(downloads[0]["info_hash"], hash('b'));
    assert_eq!(downloads[0]["wanted_id"], entry["id"]);
    assert_eq!(
        f.wanted(&entry["id"]).await["status"],
        "downloading",
        "{downloads:?}"
    );

    // Removed by hand before it finished (stopped to move the downloads folder, say): searching
    // again takes it again.
    let remove = format!("/api/v1/downloads/{}", downloads[0]["id"]);
    assert_eq!(
        f.send(Method::DELETE, &remove, None).await.0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(f.wanted(&entry["id"]).await["status"], "upgradable");
    let search = format!("/api/v1/wanted/{}/search", entry["id"]);
    let (status, outcome) = f.send(Method::POST, &search, None).await;
    assert_eq!(status, StatusCode::OK, "{outcome}");
    assert_eq!(
        outcome["grabbed"].as_array().map(Vec::len),
        Some(1),
        "{outcome}"
    );
    let downloads = f.downloads().await;
    assert_eq!(downloads.len(), 1);
    assert_eq!(downloads[0]["info_hash"], hash('b'));

    // Once finished, it is never grabbed again, and 720p is no upgrade: Search now grabs nothing.
    sqlx::query("UPDATE downloads SET completed_at = '2026-01-02T00:00:00Z'")
        .execute(&f.state.db)
        .await
        .unwrap();
    let remove = format!("/api/v1/downloads/{}", downloads[0]["id"]);
    assert_eq!(
        f.send(Method::DELETE, &remove, None).await.0,
        StatusCode::NO_CONTENT
    );
    let (status, outcome) = f.send(Method::POST, &search, None).await;
    assert_eq!(status, StatusCode::OK, "{outcome}");
    assert_eq!(outcome["grabbed"], json!([]));
    assert!(f.downloads().await.is_empty());

    // Manual search shows every release with its decision; a rejected one can still be grabbed.
    let (_, releases) = f
        .send(
            Method::GET,
            &format!("/api/v1/wanted/{}/releases", entry["id"]),
            None,
        )
        .await;
    let releases = releases.as_array().unwrap();
    assert_eq!(releases.len(), 4);
    let old = releases
        .iter()
        .find(|r| r["info_hash"] == hash('a'))
        .unwrap();
    assert_eq!(old["decision"]["accepted"], false, "{old}");
    let grab = json!({ "link": old["download"], "release_title": old["title"], "guid": old["guid"], "wanted_id": entry["id"] });
    let (status, download) = f.send(Method::POST, "/api/v1/downloads", Some(grab)).await;
    assert_eq!(status, StatusCode::CREATED, "{download}");
    assert_eq!(download["wanted_id"], entry["id"]);
    // Listed again, it reads as already in Downloads; the others don't.
    let (_, releases) = f
        .send(
            Method::GET,
            &format!("/api/v1/wanted/{}/releases", entry["id"]),
            None,
        )
        .await;
    for r in releases.as_array().unwrap() {
        assert_eq!(r["in_downloads"], r["info_hash"] == hash('a'), "{r}");
    }

    // Removing the wanted entry keeps the download.
    let (status, _) = f
        .send(
            Method::DELETE,
            &format!("/api/v1/wanted/{}", entry["id"]),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let downloads = f.downloads().await;
    assert_eq!(downloads.len(), 1);
    assert!(downloads[0]["wanted_id"].is_null());
}

#[tokio::test]
async fn release_rules_decide_what_is_grabbed_on_its_own() {
    use lithium_server::acquire::monitor::Job;
    let owned = fixture(true).await;
    let f = &owned;
    let (_, entry) = f
        .add(json!({ "library_id": f.movies, "kind": "movie", "provider_id": "603", "search": false }))
        .await;
    let id = entry["id"].as_i64().unwrap();
    let automatic = || async {
        f.state.monitor.request(&f.state, Job::Entry(id));
        f.state.monitor.wait_idle().await;
        f.downloads().await
    };
    let remove_downloads = || async {
        for d in f.downloads().await {
            let uri = format!("/api/v1/downloads/{}", d["id"]);
            assert_eq!(
                f.send(Method::DELETE, &uri, None).await.0,
                StatusCode::NO_CONTENT
            );
        }
    };

    // The per-hour limits of the default profile became sizes (× 110 min a movie, × 45 an episode).
    let (_, profiles) = f.send(Method::GET, "/api/v1/quality-profiles", None).await;
    let any_hd = profiles
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["name"] == "Any HD")
        .unwrap()
        .clone();
    assert_eq!(
        (
            &any_hd["movie_min_mb"],
            &any_hd["movie_max_mb"],
            &any_hd["episode_min_mb"],
            &any_hd["episode_max_mb"]
        ),
        (&json!(550), &json!(36666), &json!(225), &json!(15000))
    );
    assert_eq!(any_hd["min_confidence"], 70);
    assert_eq!(any_hd["delay_hours"], 0);
    let uri = format!("/api/v1/quality-profiles/{}", any_hd["id"]);
    let set = |changes: Value| {
        let mut body = any_hd.clone();
        for (k, v) in changes.as_object().unwrap() {
            body[k] = v.clone();
        }
        let uri = uri.clone();
        async move { f.send(Method::PUT, &uri, Some(body)).await }
    };
    for bad in [
        json!({ "movie_min_mb": 5000, "movie_max_mb": 4000 }),
        json!({ "episode_min_mb": -1 }),
        json!({ "min_confidence": 101 }),
        json!({ "codecs_blocked": ["mp4"] }),
        json!({ "hdr_blocked": ["hdr12"] }),
        json!({ "max_age_days": 0 }),
    ] {
        assert_eq!(set(bad.clone()).await.0, StatusCode::BAD_REQUEST, "{bad}");
    }

    // A movie size minimum and a blocked group leave nothing to grab; the list says why.
    let (status, saved) = set(json!({ "movie_min_mb": 5000, "groups_blocked": ["GRP"], "codecs_blocked": ["xvid"], "required": [] })).await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    assert_eq!(saved["groups_blocked"], json!(["GRP"]));
    assert!(automatic().await.is_empty());
    let (_, releases) = f
        .send(Method::GET, &format!("/api/v1/wanted/{id}/releases"), None)
        .await;
    let release = |c: char| {
        releases
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["info_hash"] == hash(c))
            .unwrap()
            .clone()
    };
    assert_eq!(
        release('a')["decision"]["rejections"],
        json!(["Too small for a movie (3.7 GB, at least 4.9 GB)"])
    );
    assert_eq!(
        release('b')["decision"]["rejections"],
        json!(["Release group GRP is blocked"])
    );
    assert_eq!(release('b')["confidence"], 100);
    assert_eq!(
        release('b')["confidence_reasons"],
        json!([
            "title matches",
            "year matches",
            "size fits",
            "not an episode"
        ])
    );
    // A close spelling stays below the default minimum.
    assert_eq!(release('g')["confidence"], 65);
    assert_eq!(
        release('g')["decision"]["rejections"],
        json!(["Not sure it's this title (confidence 65, needs 70)"])
    );
    assert!(release('c')["confidence"].as_i64().unwrap() < 70);

    // A lower minimum takes the misspelled release.
    set(json!({ "groups_blocked": ["GRP"], "min_confidence": 60 })).await;
    let grabbed = automatic().await;
    assert_eq!(grabbed.len(), 1);
    assert_eq!(grabbed[0]["info_hash"], hash('g'));
    remove_downloads().await;

    // Waiting for a better release: the 720p, below the cutoff, waits two hours on its own…
    let (status, _) = set(json!({ "groups_blocked": ["GRP"], "delay_hours": 2 })).await;
    assert_eq!(status, StatusCode::OK);
    assert!(automatic().await.is_empty());
    let (_, releases) = f
        .send(Method::GET, &format!("/api/v1/wanted/{id}/releases"), None)
        .await;
    let waiting = releases
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["info_hash"] == hash('a'))
        .unwrap();
    assert_eq!(
        waiting["decision"]["rejections"],
        json!(["Waiting for a better release: 2 h 0 min left"]),
        "{waiting}"
    );
    // …and is taken once the wait is over.
    sqlx::query(
        "UPDATE release_waits SET first_seen = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-3 hours')",
    )
    .execute(&f.state.db)
    .await
    .unwrap();
    let grabbed = automatic().await;
    assert_eq!(grabbed.len(), 1);
    assert_eq!(grabbed[0]["info_hash"], hash('a'));
    // A person's Search now doesn't wait.
    remove_downloads().await;
    assert!(automatic().await.is_empty(), "a new wait started");
    let (status, outcome) = f
        .send(Method::POST, &format!("/api/v1/wanted/{id}/search"), None)
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        outcome["grabbed"].as_array().map(Vec::len),
        Some(1),
        "{outcome}"
    );
}

#[tokio::test]
async fn shows_take_a_season_pack_and_monitor_episodes() {
    let f = fixture(false).await;
    let (_, found) = f
        .send(
            Method::GET,
            "/api/v1/discover/search?kind=show&q=Breaking%20Bad",
            None,
        )
        .await;
    assert_eq!(found[0]["provider_id"], "169");
    assert!(found[0]["wanted_id"].is_null());

    let (status, entry) = f
        .add(json!({ "library_id": f.shows, "kind": "show", "provider_id": "169" }))
        .await;
    assert_eq!(status, StatusCode::CREATED, "{entry}");
    assert_eq!(entry["episodes"].as_array().unwrap().len(), 4);

    // Three aired, missing episodes of season 1: one pack instead of three episodes.
    let downloads = f.downloads().await;
    assert_eq!(downloads.len(), 1, "{downloads:?}");
    assert_eq!(downloads[0]["info_hash"], hash('d'));
    assert_eq!(downloads[0]["season"], 1);
    assert_eq!(downloads[0]["episodes"], json!([]));
    let entry = f.wanted(&entry["id"]).await;
    assert_eq!(entry["status"], "downloading");
    assert_eq!(entry["missing"], 0);
    let statuses: Vec<&str> = entry["episodes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["status"].as_str().unwrap())
        .collect();
    assert_eq!(
        statuses,
        ["downloading", "downloading", "downloading", "missing"]
    );

    let (_, found) = f
        .send(
            Method::GET,
            "/api/v1/discover/search?kind=show&q=Breaking%20Bad",
            None,
        )
        .await;
    assert_eq!(found[0]["wanted_id"], entry["id"]);
    let again = json!({ "library_id": f.shows, "kind": "show", "provider_id": "169" });
    assert_eq!(f.add(again).await.0, StatusCode::CONFLICT);

    // Future only: aired episodes are left alone; then one is toggled back on.
    let uri = format!("/api/v1/wanted/{}", entry["id"]);
    let (status, entry) = f
        .send(Method::PATCH, &uri, Some(json!({ "monitor": "future" })))
        .await;
    assert_eq!(status, StatusCode::OK, "{entry}");
    let monitored: Vec<bool> = entry["episodes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["monitored"].as_bool().unwrap())
        .collect();
    assert_eq!(monitored, [false, false, false, true]);
    let toggle = json!({ "episodes": [{ "season": 1, "episode": 2, "monitored": true }] });
    let (_, entry) = f.send(Method::PATCH, &uri, Some(toggle)).await;
    assert_eq!(entry["episodes"][1]["monitored"], true);
    let (status, _) = f
        .send(Method::PATCH, &uri, Some(json!({ "monitor": "sometimes" })))
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // None, then one episode checked: that one is looked for, not left out with the show.
    let (_, entry) = f
        .send(Method::PATCH, &uri, Some(json!({ "monitor": "none" })))
        .await;
    assert_eq!(entry["missing"], 0);
    let toggle = json!({ "episodes": [{ "season": 1, "episode": 2, "monitored": true }] });
    let (_, entry) = f.send(Method::PATCH, &uri, Some(toggle)).await;
    assert_eq!(entry["monitor"], "some");
    let monitored = |entry: &serde_json::Value| -> Vec<bool> {
        let episodes = entry["episodes"].as_array().unwrap();
        episodes.iter().map(|e| e["monitored"] == true).collect()
    };
    assert_eq!(monitored(&entry), [false, true, false, false]);
    let (_, entry) = f
        .send(Method::PATCH, &uri, Some(json!({ "monitor": "some" })))
        .await;
    assert_eq!(monitored(&entry), [false, true, false, false]);
}

#[tokio::test]
async fn recent_releases_are_matched_to_wanted_movies() {
    let f = fixture(true).await;
    let (_, entry) = f
        .add(json!({ "library_id": f.movies, "kind": "movie", "provider_id": "603", "search": false }))
        .await;
    assert!(f.downloads().await.is_empty(), "search was off");
    assert_eq!(entry["status"], "missing");

    let grabbed = lithium_server::acquire::monitor::rss(&f.state)
        .await
        .unwrap();
    assert_eq!(grabbed, 1);
    let downloads = f.downloads().await;
    assert_eq!(downloads.len(), 1);
    assert_eq!(downloads[0]["info_hash"], hash('e'));
    // Already downloading: the next check grabs nothing.
    assert_eq!(
        lithium_server::acquire::monitor::rss(&f.state)
            .await
            .unwrap(),
        0
    );
}

#[tokio::test]
async fn wanted_titles_use_their_librarys_indexers_for_their_type() {
    let f = fixture(true).await;
    let (_, indexers) = f.send(Method::GET, "/api/v1/indexers", None).await;
    let t = indexers[0]["id"].clone();
    let (status, other) = f
        .send(
            Method::POST,
            "/api/v1/indexers",
            Some(json!({ "name": "U", "kind": "torznab", "url": "http://127.0.0.1:9/x" })),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED);
    let library = format!("/api/v1/libraries/{}", f.movies);
    let (status, _) = f
        .send(
            Method::PATCH,
            &library,
            Some(json!({ "indexer_ids": [other["id"]] })),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    let (status, _) = f
        .send(
            Method::PATCH,
            &library,
            Some(json!({ "indexer_ids": [999] })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // The library keeps to U: T's releases are neither searched nor taken from its feed.
    let (_, entry) = f
        .add(json!({ "library_id": f.movies, "kind": "movie", "provider_id": "603" }))
        .await;
    assert_eq!(entry["status"], "missing");
    assert_eq!(
        lithium_server::acquire::monitor::rss(&f.state)
            .await
            .unwrap(),
        0
    );
    assert!(f.downloads().await.is_empty());

    // Every indexer again, but T is used for music only.
    f.send(
        Method::PATCH,
        &library,
        Some(json!({ "indexer_ids": null })),
    )
    .await;
    let indexer = format!("/api/v1/indexers/{t}");
    f.send(Method::PATCH, &indexer, Some(json!({ "media": ["album"] })))
        .await;
    assert_eq!(
        lithium_server::acquire::monitor::rss(&f.state)
            .await
            .unwrap(),
        0
    );
    assert!(f.downloads().await.is_empty());

    // T for movies too: its feed's release is grabbed.
    f.send(
        Method::PATCH,
        &indexer,
        Some(json!({ "media": ["movie", "album"] })),
    )
    .await;
    assert_eq!(
        lithium_server::acquire::monitor::rss(&f.state)
            .await
            .unwrap(),
        1
    );
    assert_eq!(f.downloads().await[0]["info_hash"], hash('e'));
}

#[tokio::test]
async fn a_download_is_replaced_by_the_next_best_release() {
    let f = fixture(true).await;
    let (_, entry) = f
        .add(json!({ "library_id": f.movies, "kind": "movie", "provider_id": "603" }))
        .await;
    let first = f.downloads().await;
    assert_eq!(first.len(), 1);
    assert_eq!(first[0]["info_hash"], hash('b'));

    // Replaced: the 1080p Blu-ray goes with its files, and the 720p is grabbed in its place.
    let uri = format!("/api/v1/downloads/{}/replace", first[0]["id"]);
    let (status, _) = f.send(Method::POST, &uri, None).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    f.state.monitor.wait_idle().await;
    let next = f.downloads().await;
    assert_eq!(next.len(), 1, "{next:?}");
    assert_eq!(next[0]["info_hash"], hash('a'));
    assert_eq!(next[0]["wanted_id"], entry["id"]);

    // Removed by hand, then searched for by a person: the 720p comes back, the replaced Blu-ray never.
    let (status, _) = f
        .send(
            Method::DELETE,
            &format!("/api/v1/downloads/{}", next[0]["id"]),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let uri = format!("/api/v1/wanted/{}/search", entry["id"]);
    let (status, outcome) = f.send(Method::POST, &uri, None).await;
    assert_eq!(status, StatusCode::OK, "{outcome}");
    let next = f.downloads().await;
    assert_eq!(next.len(), 1, "{next:?}");
    assert_eq!(next[0]["info_hash"], hash('a'));

    // A download added by hand has no title to search again.
    sqlx::query("UPDATE downloads SET wanted_id = NULL")
        .execute(&f.state.db)
        .await
        .unwrap();
    let uri = format!("/api/v1/downloads/{}/replace", next[0]["id"]);
    assert_eq!(
        f.send(Method::POST, &uri, None).await.0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        f.send(Method::POST, "/api/v1/downloads/999/replace", None)
            .await
            .0,
        StatusCode::NOT_FOUND
    );

    // Asking for peers: refused once paused, and for no download.
    let id = &next[0]["id"];
    f.send(Method::POST, &format!("/api/v1/downloads/{id}/pause"), None)
        .await;
    assert_eq!(
        f.send(
            Method::POST,
            &format!("/api/v1/downloads/{id}/announce"),
            None
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        f.send(Method::POST, "/api/v1/downloads/999/announce", None)
            .await
            .0,
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn adding_is_checked_and_admin_only() {
    let f = fixture(false).await;
    let movie = json!({ "library_id": f.movies, "kind": "movie", "provider_id": "603" });
    let (status, problem) = f.add(movie).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(
        problem["detail"].as_str().unwrap().contains("TMDB key"),
        "{problem}"
    );
    let (status, _) = f
        .send(
            Method::GET,
            "/api/v1/discover/search?kind=movie&q=Matrix",
            None,
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let wrong_library = json!({ "library_id": f.movies, "kind": "show", "provider_id": "169" });
    assert_eq!(f.add(wrong_library).await.0, StatusCode::BAD_REQUEST);
    let unknown = json!({ "library_id": f.shows, "kind": "show", "provider_id": "5" });
    assert_eq!(f.add(unknown).await.0, StatusCode::BAD_REQUEST);
    let grab =
        json!({ "link": format!("magnet:?xt=urn:btih:{}", "9".repeat(40)), "wanted_id": 999 });
    assert_eq!(
        f.send(Method::POST, "/api/v1/downloads", Some(grab))
            .await
            .0,
        StatusCode::BAD_REQUEST
    );

    let (_, user) = create_user(&f.app, &f.token, "sam", "user").await;
    let response = call(&f.app, Method::GET, "/api/v1/wanted", Some(&user), None).await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
}

impl Fixture {
    fn folder(&self, kind: &str) -> std::path::PathBuf {
        self._media.path().join(kind)
    }

    /// A finished download for `wanted` with `files` (relative path, content) in the downloads folder.
    async fn finished(
        &self,
        wanted: &Value,
        name: &str,
        season: Option<i64>,
        files: &[(&str, &str)],
    ) -> i64 {
        let root = self._data.path().join("downloads").join(name);
        for (path, content) in files {
            let path = root.join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, content).unwrap();
        }
        sqlx::query_scalar(
            "INSERT INTO downloads (info_hash, name, source, state, added_at, completed_at, wanted_id, season)
             VALUES (lower(hex(randomblob(20))), ?, 'magnet:', 'seeding', '2026-01-01', '2026-01-01', ?, ?) RETURNING id",
        )
        .bind(name)
        .bind(wanted["id"].as_i64())
        .bind(season)
        .fetch_one(&self.state.db)
        .await
        .unwrap()
    }

    async fn import(&self, id: i64) -> Value {
        lithium_server::acquire::import::import(&self.state, id)
            .await
            .unwrap();
        let downloads = self.downloads().await;
        downloads.into_iter().find(|d| d["id"] == id).unwrap()
    }
}

/// Every file under `dir` with its content, to prove nothing else changed.
fn snapshot(dir: &std::path::Path) -> Vec<(String, Vec<u8>)> {
    let mut out = Vec::new();
    let mut pending = vec![dir.to_path_buf()];
    while let Some(path) = pending.pop() {
        if path.is_dir() {
            pending.extend(std::fs::read_dir(&path).unwrap().map(|e| e.unwrap().path()));
        } else {
            out.push((
                path.strip_prefix(dir).unwrap().display().to_string(),
                std::fs::read(&path).unwrap(),
            ));
        }
    }
    out.sort();
    out
}

#[tokio::test]
async fn finished_movies_are_imported_renamed_and_upgraded_safely() {
    let f = fixture(true).await;
    let (_, movie) = f
        .add(json!({ "library_id": f.movies, "kind": "movie", "provider_id": "603", "search": false }))
        .await;
    let name = "The.Matrix.1999.1080p.BluRay.x264-GRP";
    let id = f
        .finished(
            &movie,
            name,
            None,
            &[
                (&format!("{name}.mkv"), "the movie, in 1080p"),
                (&format!("{name}.en.srt"), "subtitles"),
                ("Sample/sample.mkv", "sample"),
            ],
        )
        .await;
    let downloads = f._data.path().join("downloads");
    let before = snapshot(&downloads);

    // Before the import: where it goes, below the library folder, named with the library's naming.
    let (status, plan) = f
        .send(
            Method::GET,
            &format!("/api/v1/downloads/{id}/destination"),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{plan}");
    assert_eq!(plan["library_id"], f.movies);
    assert_eq!(
        plan["files"],
        json!(["The Matrix (1999)/The Matrix (1999) - Blu-ray 1080p.mkv"])
    );

    let download = f.import(id).await;
    assert!(download["import_error"].is_null(), "{download}");
    assert!(download["imported_at"].is_string());
    let folder = f.folder("movies").join("The Matrix (1999)");
    assert_eq!(
        std::fs::read_to_string(folder.join("The Matrix (1999) - Blu-ray 1080p.mkv")).unwrap(),
        "the movie, in 1080p"
    );
    assert!(
        folder
            .join("The Matrix (1999) - Blu-ray 1080p.en.srt")
            .exists()
    );
    assert!(!folder.join("sample.mkv").exists(), "samples are skipped");
    assert_eq!(
        snapshot(&downloads),
        before,
        "the seeding source is untouched"
    );
    // At the cutoff (1080p): nothing left to get, it leaves the wanted list; its file stays.
    let (status, _) = f
        .send(
            Method::GET,
            &format!("/api/v1/wanted/{}", movie["id"]),
            None,
        )
        .await;
    assert_eq!(
        status,
        StatusCode::NOT_FOUND,
        "a finished movie leaves the list"
    );
    assert!(
        folder
            .join("The Matrix (1999) - Blu-ray 1080p.mkv")
            .exists()
    );
    let download = f
        .downloads()
        .await
        .into_iter()
        .find(|d| d["id"] == id)
        .unwrap();
    assert!(
        download["imported_at"].is_string(),
        "its download stays: {download}"
    );

    // Wanted again, for a 4K copy. Older versions replaced: the 1080p Lithium imported goes, the
    // owner's own file stays.
    let (status, movie) = f
        .add(json!({ "library_id": f.movies, "kind": "movie", "provider_id": "603", "search": false }))
        .await;
    assert_eq!(status, StatusCode::CREATED, "wanted again: {movie}");
    let uri = format!("/api/v1/libraries/{}", f.movies);
    let (status, library) = f
        .send(
            Method::PATCH,
            &uri,
            Some(json!({ "replace_upgrades": true })),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{library}");
    std::fs::write(folder.join("The.Matrix.1999.720p.HDTV.mkv"), "owner's copy").unwrap();
    let better = "The.Matrix.1999.2160p.WEB-DL.x265-UHD";
    let id = f
        .finished(
            &movie,
            better,
            None,
            &[(&format!("{better}.mkv"), "the movie, in 4K")],
        )
        .await;
    let (_, plan) = f
        .send(
            Method::GET,
            &format!("/api/v1/downloads/{id}/destination"),
            None,
        )
        .await;
    assert_eq!(
        plan["files"],
        json!(["The Matrix (1999)/The Matrix (1999) - WEB-DL 2160p.mkv"])
    );
    let download = f.import(id).await;
    assert!(download["import_error"].is_null(), "{download}");
    assert_eq!(
        std::fs::read_to_string(folder.join("The Matrix (1999) - WEB-DL 2160p.mkv")).unwrap(),
        "the movie, in 4K"
    );
    assert!(
        !folder
            .join("The Matrix (1999) - Blu-ray 1080p.mkv")
            .exists(),
        "Lithium's older import was replaced"
    );
    assert!(
        !folder
            .join("The Matrix (1999) - Blu-ray 1080p.en.srt")
            .exists(),
        "with its subtitles"
    );
    assert_eq!(
        std::fs::read_to_string(folder.join("The.Matrix.1999.720p.HDTV.mkv")).unwrap(),
        "owner's copy"
    );
}

/// The owner's own file can have the very name and size of a release: an upgrade never deletes it.
#[tokio::test]
async fn an_upgrade_keeps_the_owners_file_found_where_a_download_goes() {
    let f = fixture(true).await;
    let uri = format!("/api/v1/libraries/{}", f.movies);
    let replace = json!({ "replace_upgrades": true });
    let (status, _) = f.send(Method::PATCH, &uri, Some(replace)).await;
    assert_eq!(status, StatusCode::OK);
    let wanted =
        json!({ "library_id": f.movies, "kind": "movie", "provider_id": "603", "search": false });
    let (_, movie) = f.add(wanted.clone()).await;
    let own = f
        .folder("movies")
        .join("The Matrix (1999)/The Matrix (1999) - Blu-ray 1080p.mkv");
    std::fs::create_dir_all(own.parent().unwrap()).unwrap();
    std::fs::write(&own, "owner's film, 1080p").unwrap();
    let name = "The.Matrix.1999.1080p.BluRay.x264-GRP";
    let file = format!("{name}.mkv");
    let id = f
        .finished(&movie, name, None, &[(&file, "the movie, in 1080p")])
        .await;
    let download = f.import(id).await;
    assert!(download["import_error"].is_null(), "{download}");

    let (status, movie) = f.add(wanted).await;
    assert_eq!(status, StatusCode::CREATED, "wanted again: {movie}");
    let name = "The.Matrix.1999.2160p.WEB-DL.x265-UHD";
    let file = format!("{name}.mkv");
    let id = f
        .finished(&movie, name, None, &[(&file, "the movie, in 4K")])
        .await;
    let download = f.import(id).await;
    assert!(download["import_error"].is_null(), "{download}");
    assert!(
        own.with_file_name("The Matrix (1999) - WEB-DL 2160p.mkv")
            .exists()
    );
    assert_eq!(
        std::fs::read_to_string(&own).expect("the owner's file is still there"),
        "owner's film, 1080p"
    );
}

/// A magnet still waiting for a peer: its files aren't known, so where they go is guessed.
#[tokio::test]
async fn unknown_files_are_guessed_from_the_release() {
    let f = fixture(true).await;
    let queued = |wanted: &Value, release: &str, season: Option<i64>| {
        sqlx::query_scalar::<_, i64>(
            "INSERT INTO downloads (info_hash, name, release_title, source, state, added_at, wanted_id, season)
             VALUES (lower(hex(randomblob(20))), 'magnet name', ?, 'magnet:', 'queued', '2026-01-01', ?, ?) RETURNING id",
        )
        .bind(release.to_owned())
        .bind(wanted["id"].as_i64())
        .bind(season)
        .fetch_one(&f.state.db)
    };
    let plan = |id: i64| format!("/api/v1/downloads/{id}/destination");

    let (_, movie) = f
        .add(json!({ "library_id": f.movies, "kind": "movie", "provider_id": "603", "search": false }))
        .await;
    let id = queued(&movie, "The.Matrix.1999.1080p.BluRay.x264-GRP", None)
        .await
        .unwrap();
    let (status, guess) = f.send(Method::GET, &plan(id), None).await;
    assert_eq!(status, StatusCode::OK, "{guess}");
    assert_eq!(guess["guessed"], true);
    assert_eq!(guess["folder"], "The Matrix (1999)");
    assert_eq!(
        guess["files"],
        json!(["The Matrix (1999)/The Matrix (1999) - Blu-ray 1080p.mkv"])
    );

    // A season pack: one file per wanted episode of the season, in its season folder.
    let (_, show) = f
        .add(
            json!({ "library_id": f.shows, "kind": "show", "provider_id": "169", "search": false }),
        )
        .await;
    let id = queued(&show, "Breaking.Bad.S01.1080p.WEB", Some(1))
        .await
        .unwrap();
    let (status, guess) = f.send(Method::GET, &plan(id), None).await;
    assert_eq!(status, StatusCode::OK, "{guess}");
    assert_eq!(guess["guessed"], true);
    assert_eq!(guess["folder"], "Breaking Bad/Season 01", "{guess}");
    let episodes: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM wanted_episodes WHERE wanted_id = ? AND season = 1",
    )
    .bind(show["id"].as_i64())
    .fetch_one(&f.state.db)
    .await
    .unwrap();
    assert!(episodes > 0);
    assert_eq!(
        guess["files"].as_array().unwrap().len() as i64,
        episodes,
        "{guess}"
    );
}

#[tokio::test]
async fn imports_fetch_subtitles_in_automatic_languages() {
    let f = fixture(true).await;
    let settings = json!({ "api_key": "key", "languages": ["fre", "eng"] });
    assert_eq!(
        f.send(Method::PUT, "/api/v1/settings/subtitles", Some(settings))
            .await
            .0,
        StatusCode::OK
    );
    let (_, movie) = f
        .add(json!({ "library_id": f.movies, "kind": "movie", "provider_id": "603", "search": false }))
        .await;
    let name = "The.Matrix.1999.1080p.BluRay.x264-GRP";
    let id = f
        .finished(&movie, name, None, &[(&format!("{name}.mkv"), "the movie")])
        .await;
    let download = f.import(id).await;
    assert!(download["import_error"].is_null(), "{download}");
    let languages: Vec<String> = sqlx::query_scalar("SELECT language FROM subtitles")
        .fetch_all(&f.state.db)
        .await
        .unwrap();
    assert_eq!(languages, ["fre"], "French was found; English had no match");
    let folder = f.folder("movies").join("The Matrix (1999)");
    assert_eq!(
        std::fs::read_dir(folder).unwrap().count(),
        1,
        "subtitles stay on the server"
    );
}

#[tokio::test]
async fn packs_import_targeted_episodes_without_overwriting() {
    let f = fixture(false).await;
    let (_, show) = f
        .add(
            json!({ "library_id": f.shows, "kind": "show", "provider_id": "169", "search": false }),
        )
        .await;
    // Where the naming puts episode 2: the owner already has a file there.
    let season = f.folder("shows").join("Breaking Bad").join("Season 01");
    std::fs::create_dir_all(&season).unwrap();
    std::fs::write(season.join("E02 Cat's in the Bag.mkv"), "the owner's file").unwrap();
    let id = f
        .finished(
            &show,
            "Breaking.Bad.S01.720p",
            Some(1),
            &[
                ("Breaking.Bad.S01E01.mkv", "one"),
                ("Breaking.Bad.S01E02.mkv", "two"),
                ("Breaking.Bad.S01E03.mkv", "three"),
                ("Breaking.Bad.S02E01.mkv", "not in this season"),
            ],
        )
        .await;

    let download = f.import(id).await;
    assert!(download["import_error"].is_null(), "{download}");
    assert_eq!(
        std::fs::read_to_string(season.join("E01 Pilot.mkv")).unwrap(),
        "one"
    );
    assert_eq!(
        std::fs::read_to_string(season.join("E02 Cat's in the Bag.mkv")).unwrap(),
        "the owner's file"
    );
    assert_eq!(
        std::fs::read_to_string(season.join("E02 Cat's in the Bag (2).mkv")).unwrap(),
        "two"
    );
    assert!(!f.folder("shows").join("Breaking Bad").join("02").exists());
    let entry = f.wanted(&show["id"]).await;
    let statuses: Vec<&str> = entry["episodes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["status"].as_str().unwrap())
        .collect();
    assert_eq!(
        statuses,
        ["available", "available", "available", "missing"],
        "{entry}"
    );
}

#[tokio::test]
async fn templates_with_folders_lay_out_imports() {
    let f = fixture(false).await;
    let (_, show) = f
        .add(
            json!({ "library_id": f.shows, "kind": "show", "provider_id": "169", "search": false }),
        )
        .await;
    // The owner's own layout differs: the template decides where new episodes go, reusing
    // folders that differ only in case.
    let old = f.folder("shows").join("breaking bad").join("S01");
    std::fs::create_dir_all(&old).unwrap();
    let settings =
        json!({ "episode_template": "{show}/season {season}/{episode} - {episode_title}" });
    let (status, saved) = f
        .send(Method::PUT, "/api/v1/settings/downloads", Some(settings))
        .await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    let (status, _) = f
        .send(
            Method::PATCH,
            &format!("/api/v1/libraries/{}", f.shows),
            Some(json!({})),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    let id = f
        .finished(
            &show,
            "Breaking.Bad.S01E02.720p",
            Some(1),
            &[("Breaking.Bad.S01E02.720p.HDTV.mkv", "two")],
        )
        .await;
    sqlx::query("UPDATE downloads SET episodes = '[2]' WHERE id = ?")
        .bind(id)
        .execute(&f.state.db)
        .await
        .unwrap();

    let download = f.import(id).await;
    assert!(download["import_error"].is_null(), "{download}");
    let imported = f
        .folder("shows")
        .join("breaking bad")
        .join("season 01")
        .join("02 - Cat's in the Bag.mkv");
    assert_eq!(std::fs::read_to_string(&imported).unwrap(), "two");
    assert_eq!(std::fs::read_dir(&old).unwrap().count(), 0);

    // Unsafe templates are refused, and a bad field saves nothing.
    let (status, _) = f
        .send(
            Method::PUT,
            "/api/v1/settings/downloads",
            Some(json!({ "movie_template": "../{title}" })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) = f
        .send(
            Method::PUT,
            "/api/v1/settings/downloads",
            Some(json!({ "episode_template": "{show}", "folder": "relative" })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (_, settings) = f
        .send(Method::GET, "/api/v1/settings/downloads", None)
        .await;
    assert_eq!(
        settings["episode_template"],
        "{show}/season {season}/{episode} - {episode_title}"
    );

    let preview = json!({ "movie_template": "{title} ({year})/{title}", "episode_template": "{show}/Season {season}/{show} S{season}E{episode}" });
    let (status, shown) = f
        .send(
            Method::POST,
            "/api/v1/settings/downloads/preview",
            Some(preview),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{shown}");
    assert_eq!(shown["movie"], "Dune (2021)/Dune.mkv");
    assert_eq!(
        shown["episode"],
        "Breaking Bad/Season 01/Breaking Bad S01E02.mkv"
    );
    let (status, problem) = f
        .send(
            Method::POST,
            "/api/v1/settings/downloads/preview",
            Some(json!({ "episode_template": "{show}//x" })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{problem}");

    // Tracks: the default, a preview, and tokens of another kind refused.
    assert_eq!(
        settings["track_template"],
        "{artist.name}/{album.title} ({album.year})/{track.number} {track.title}"
    );
    let (status, shown) = f
        .send(
            Method::POST,
            "/api/v1/settings/downloads/preview",
            Some(json!({ "track_template": "{artist.name}/{album.title} ({album.year})/[{disc.number}-]{track.number} {track.title}" })),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{shown}");
    assert_eq!(
        shown["track"],
        "Muse/Origin of Symmetry (2001)/1-01 New Born.flac"
    );
    let (status, problem) = f
        .send(
            Method::PUT,
            "/api/v1/settings/downloads",
            Some(json!({ "track_template": "{movie.title}" })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(
        problem["detail"]
            .as_str()
            .unwrap()
            .contains("is for movies"),
        "{problem}"
    );
}

#[tokio::test]
async fn saved_templates_move_to_the_dotted_names() {
    let (state, _dir) = common::state().await;
    let old = [
        (
            "import_movie_template",
            "{title} ({year}) - {quality} {{tmdb-{tmdb}}}",
        ),
        (
            "import_episode_template",
            "{show}/Season {season:1}/{show} - S{season}E{episodes} - {episode_title} [{year}]",
        ),
    ];
    for (key, value) in old {
        sqlx::query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
            .bind(key)
            .bind(value)
            .execute(&state.db)
            .await
            .unwrap();
    }
    sqlx::raw_sql(include_str!("../../migrations/0049_naming_tokens.sql"))
        .execute(&state.db)
        .await
        .unwrap();
    let read = |key: &'static str| {
        let db = state.db.clone();
        async move {
            sqlx::query_scalar::<_, String>("SELECT value FROM settings WHERE key = ?")
                .bind(key)
                .fetch_one(&db)
                .await
                .unwrap()
        }
    };
    assert_eq!(
        read("import_movie_template").await,
        "{movie.title} ({movie.year}) - {release.quality} {{tmdb-{ids.tmdb}}}"
    );
    assert_eq!(
        read("import_episode_template").await,
        "{show.title}/Season {season.number:1}/{show.title} - S{season.number}E{episode.range} - {episode.title} [{show.year}]"
    );
}

#[tokio::test]
async fn downloads_go_to_the_library_and_title_chosen() {
    let f = fixture(false).await;
    let (status, found) = f
        .send(
            Method::GET,
            "/api/v1/releases/identify?name=Breaking.Bad.S01E02.720p.HDTV.x264-GRP",
            None,
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{found}");
    assert_eq!(found["kind"], "show");
    assert_eq!(found["season"], 1);
    assert_eq!(found["episodes"], json!([2]));
    assert_eq!(found["matches"][0]["provider_id"], "169");

    // A second shows library; the show is already wanted in the first one.
    let kids = f._media.path().join("kids");
    std::fs::create_dir_all(&kids).unwrap();
    let (_, library) = f
        .send(
            Method::POST,
            "/api/v1/libraries",
            Some(json!({ "name": "Kids TV", "kind": "shows", "folders": [kids] })),
        )
        .await;
    let kids_id = library["id"].as_i64().unwrap();
    // Like the fixture's libraries: release names kept.
    f.send(
        Method::PATCH,
        &format!("/api/v1/libraries/{kids_id}"),
        Some(json!({ "replace_upgrades": false })),
    )
    .await;
    f.state.scanner.wait_idle(kids_id).await;
    let (_, show) = f
        .add(
            json!({ "library_id": f.shows, "kind": "show", "provider_id": "169", "search": false }),
        )
        .await;

    // A download added by hand, finished, without a destination: nothing is imported.
    let id = f
        .finished(
            &json!({ "id": null }),
            "Breaking.Bad.S01E02.720p",
            None,
            &[("Breaking.Bad.S01E02.mkv", "two")],
        )
        .await;
    let uri = format!("/api/v1/downloads/{id}/destination");
    let wrong = json!({ "library_id": f.movies, "title": { "kind": "show", "provider_id": "169" }, "season": 1 });
    assert_eq!(
        f.send(Method::PUT, &uri, Some(wrong)).await.0,
        StatusCode::BAD_REQUEST
    );
    let no_season =
        json!({ "library_id": kids_id, "title": { "kind": "show", "provider_id": "169" } });
    assert_eq!(
        f.send(Method::PUT, &uri, Some(no_season)).await.0,
        StatusCode::BAD_REQUEST
    );

    let chosen = json!({ "library_id": kids_id, "title": { "kind": "show", "provider_id": "169" }, "season": 1, "episodes": [2] });
    let (status, download) = f.send(Method::PUT, &uri, Some(chosen.clone())).await;
    assert_eq!(status, StatusCode::OK, "{download}");
    assert_eq!(
        download["wanted_id"], show["id"],
        "the wanted entry is reused"
    );
    assert_eq!(download["library_name"], "Kids TV");
    assert_eq!(download["wanted_title"], "Breaking Bad");
    f.state.monitor.wait_idle().await;
    let download = f
        .downloads()
        .await
        .into_iter()
        .find(|d| d["id"] == id)
        .unwrap();
    assert!(download["imported_at"].is_string(), "{download}");
    let imported = kids
        .join("Breaking Bad")
        .join("Season 01")
        .join("E02 Cat's in the Bag.mkv");
    assert_eq!(std::fs::read_to_string(imported).unwrap(), "two");
    assert_eq!(
        f.wanted(&show["id"]).await["library_id"],
        f.shows,
        "the entry stays where it was"
    );
    assert_eq!(
        f.send(Method::PUT, &uri, Some(chosen)).await.0,
        StatusCode::CONFLICT
    );

    // Later downloads of a wanted title can go to another library of the same kind.
    let (status, _) = f
        .send(
            Method::PATCH,
            &format!("/api/v1/wanted/{}", show["id"]),
            Some(json!({ "library_id": f.movies })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, moved) = f
        .send(
            Method::PATCH,
            &format!("/api/v1/wanted/{}", show["id"]),
            Some(json!({ "library_id": kids_id })),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{moved}");
    assert_eq!(moved["library_id"], kids_id);
}

#[tokio::test]
async fn a_title_downloaded_by_hand_is_wanted_without_monitoring() {
    let f = fixture(true).await;
    let id = f
        .finished(
            &json!({ "id": null }),
            "The.Matrix.1999.1080p",
            None,
            &[("The.Matrix.1999.1080p.mkv", "neo")],
        )
        .await;
    let (status, download) = f
        .send(
            Method::PUT,
            &format!("/api/v1/downloads/{id}/destination"),
            Some(json!({ "library_id": f.movies, "title": { "kind": "movie", "provider_id": "603" } })),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{download}");
    let entry = f.wanted(&download["wanted_id"]).await;
    assert_eq!(entry["monitor"], "none");
    f.state.monitor.wait_idle().await;
    assert_eq!(f.downloads().await.len(), 1, "nothing grabbed by itself");
    let download = f.downloads().await.remove(0);
    assert!(download["imported_at"].is_string(), "{download}");
    // In the library and not monitored: Wanted doesn't list it.
    let (_, list) = f.send(Method::GET, "/api/v1/wanted", None).await;
    assert_eq!(list, json!([]), "{list}");

    // Cleared before import: it goes nowhere, and the entry stays.
    let other = f
        .finished(
            &json!({ "id": download["wanted_id"] }),
            "The.Matrix.1999.720p",
            None,
            &[("The.Matrix.1999.720p.mkv", "neo")],
        )
        .await;
    sqlx::query("UPDATE downloads SET completed_at = NULL WHERE id = ?")
        .bind(other)
        .execute(&f.state.db)
        .await
        .unwrap();
    let (status, cleared) = f
        .send(
            Method::PUT,
            &format!("/api/v1/downloads/{other}/destination"),
            Some(Value::Null),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{cleared}");
    assert!(cleared["wanted_id"].is_null() && cleared["library_name"].is_null());
    assert_eq!(
        f.wanted(&download["wanted_id"]).await["id"],
        download["wanted_id"]
    );
}

#[tokio::test]
async fn libraries_name_imports_with_their_own_templates() {
    let f = fixture(false).await;
    let (_, show) = f
        .add(
            json!({ "library_id": f.shows, "kind": "show", "provider_id": "169", "search": false }),
        )
        .await;
    let library = format!("/api/v1/libraries/{}", f.shows);
    let (status, _) = f
        .send(
            Method::PATCH,
            &library,
            Some(json!({ "episode_template": "{show}/{unknown}" })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, saved) = f
        .send(
            Method::PATCH,
            &library,
            Some(json!({ "episode_template": "{show}/{season}/E{episode} {episode_title}" })),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    assert_eq!(
        saved["episode_template"],
        "{show}/{season}/E{episode} {episode_title}"
    );
    assert!(
        saved["movie_template"].is_null(),
        "the server's naming for movies"
    );

    let id = f
        .finished(
            &show,
            "Breaking.Bad.S01E02.720p",
            Some(1),
            &[("Breaking.Bad.S01E02.720p.HDTV.mkv", "two")],
        )
        .await;
    let download = f.import(id).await;
    assert!(
        download["import_error"].is_null(),
        "scanned and matched: {download}"
    );
    let imported = f
        .folder("shows")
        .join("Breaking Bad")
        .join("01")
        .join("E02 Cat's in the Bag.mkv");
    assert_eq!(std::fs::read_to_string(imported).unwrap(), "two");

    // Back to the server's naming.
    let (_, saved) = f
        .send(
            Method::PATCH,
            &library,
            Some(json!({ "episode_template": null })),
        )
        .await;
    assert!(saved["episode_template"].is_null());

    let (_, shown) = f
        .send(
            Method::POST,
            "/api/v1/settings/downloads/preview",
            Some(json!({ "episode_template": "{show}/{episode_title}", "movie_template": "{title}[ ({year})] {{tmdb-{tmdb}}}" })),
        )
        .await;
    assert_eq!(shown["episode"], "Breaking Bad/Cat's in the Bag.mkv");
    assert_eq!(shown["episode_recognized"], false);
    assert_eq!(shown["movie"], "Dune (2021)/Dune (2021) {tmdb-438631}.mkv");
    assert_eq!(shown["movie_recognized"], true);
}

#[tokio::test]
async fn failed_imports_report_and_retry() {
    let f = fixture(true).await;
    let (_, movie) = f
        .add(json!({ "library_id": f.movies, "kind": "movie", "provider_id": "603", "search": false }))
        .await;
    let id = f
        .finished(&movie, "The.Matrix.1999.1080p.WEB-DL", None, &[])
        .await;
    // Finished, not yet imported: it says so, rather than "downloading".
    let entry = f.wanted(&movie["id"]).await;
    assert_eq!(entry["download"]["stage"], "importing", "{entry}");
    assert_eq!(entry["download"]["id"], id);
    assert_eq!(entry["download"]["library_name"], "movies");
    assert_eq!(entry["library_name"], "movies");
    let download = f.import(id).await;
    assert!(
        download["import_error"]
            .as_str()
            .unwrap()
            .contains("can't be found"),
        "{download}"
    );
    // Not grabbed again while the owner can fix and retry the import; the entry says why.
    let entry = f.wanted(&movie["id"]).await;
    assert_eq!(entry["status"], "downloading");
    assert_eq!(entry["download"]["stage"], "import_failed", "{entry}");
    assert!(
        entry["download"]["import_error"]
            .as_str()
            .unwrap()
            .contains("can't be found"),
        "{entry}"
    );
    let listed = f
        .send(Method::GET, "/api/v1/wanted?kind=movie", None)
        .await
        .1;
    assert_eq!(listed[0]["download"]["stage"], "import_failed", "{listed}");

    let dir = f
        ._data
        .path()
        .join("downloads")
        .join("The.Matrix.1999.1080p.WEB-DL");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("The.Matrix.1999.1080p.WEB-DL.mkv"), "found").unwrap();
    let (status, _) = f
        .send(
            Method::POST,
            &format!("/api/v1/downloads/{id}/import"),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    f.state.monitor.wait_idle().await;
    let download = f
        .downloads()
        .await
        .into_iter()
        .find(|d| d["id"] == id)
        .unwrap();
    assert!(download["imported_at"].is_string(), "{download}");
    // In the library at the quality wanted: no longer downloading, it leaves the wanted list.
    let (status, _) = f
        .send(
            Method::GET,
            &format!("/api/v1/wanted/{}", movie["id"]),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    let manual = f
        .send(
            Method::POST,
            "/api/v1/downloads",
            Some(json!({ "link": format!("magnet:?xt=urn:btih:{}", "8".repeat(40)) })),
        )
        .await
        .1;
    let (status, _) = f
        .send(
            Method::POST,
            &format!("/api/v1/downloads/{}/import", manual["id"]),
            None,
        )
        .await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "only wanted downloads are imported"
    );
}

#[tokio::test]
async fn the_calendar_lists_episodes_and_movie_releases_with_their_status() {
    let f = fixture(true).await;
    let (_, movie) = f
        .add(json!({ "library_id": f.movies, "kind": "movie", "provider_id": "603", "search": false }))
        .await;
    assert_eq!(
        movie["cinema_date"], "2099-03-31",
        "the region's date wins: {movie}"
    );
    assert_eq!(
        movie["digital_date"], "2099-06-01",
        "else the earliest anywhere"
    );
    assert!(movie["physical_date"].is_null());
    let (_, show) = f
        .add(
            json!({ "library_id": f.shows, "kind": "show", "provider_id": "169", "search": false }),
        )
        .await;

    let (status, past) = f
        .send(
            Method::GET,
            "/api/v1/calendar?from=2008-01-15&to=2008-02-15",
            None,
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{past}");
    let past = past.as_array().unwrap();
    let days: Vec<(&str, i64, &str)> = past
        .iter()
        .map(|e| {
            (
                e["date"].as_str().unwrap(),
                e["episode"].as_i64().unwrap(),
                e["status"].as_str().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        days,
        [
            ("2008-01-20", 1, "missing"),
            ("2008-01-27", 2, "missing"),
            ("2008-02-10", 3, "missing")
        ]
    );
    assert_eq!(past[0]["wanted_id"], show["id"]);
    assert_eq!(past[0]["episode_title"], "Pilot");

    let (_, future) = f
        .send(
            Method::GET,
            "/api/v1/calendar?from=2099-03-01&to=2099-04-30",
            None,
        )
        .await;
    assert_eq!(future[0]["release"], "cinema");
    assert_eq!(future[0]["status"], "upcoming");
    assert_eq!(future.as_array().unwrap().len(), 1);

    for bad in [
        "from=2099-01-01&to=2099-12-31",
        "from=2099-02-01&to=2099-01-01",
        "from=soon&to=later",
    ] {
        let (status, _) = f
            .send(Method::GET, &format!("/api/v1/calendar?{bad}"), None)
            .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{bad}");
    }
}

#[tokio::test]
async fn the_calendars_list_albums() {
    let f = fixture(false).await;
    let (status, album) = f
        .add(json!({ "kind": "album", "provider_id": "rg-sia", "library_id": f.music, "search": false }))
        .await;
    assert_eq!(status, StatusCode::CREATED, "{album}");

    // A wanted album on its release day (MusicBrainz first release), with its artist and status.
    let (status, days) = f
        .send(
            Method::GET,
            "/api/v1/calendar?from=2014-07-01&to=2014-07-10",
            None,
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{days}");
    let days = days.as_array().unwrap();
    assert_eq!(days.len(), 1, "{days:?}");
    assert_eq!(days[0]["date"], "2014-07-04");
    assert_eq!(days[0]["kind"], "album");
    assert_eq!(days[0]["artist"], "Sia");
    assert_eq!(days[0]["status"], "missing");
    assert_eq!(days[0]["wanted_id"], album["id"]);

    // Discover: albums and EPs coming out (not singles), the wanted one marked.
    let (from, to) = (day_from_today(0), day_from_today(6));
    let (status, found) = f
        .send(
            Method::GET,
            &format!("/api/v1/calendar/discover?kind=album&from={from}&to={to}"),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{found}");
    let found = found.as_array().unwrap();
    let ids: Vec<&str> = found
        .iter()
        .map(|u| u["provider_id"].as_str().unwrap())
        .collect();
    assert_eq!(ids, ["rg-sia", "rg-new"]);
    assert_eq!(found[0]["wanted_id"], album["id"]);
    assert!(found[1]["wanted_id"].is_null());
    assert_eq!(found[1]["subtitle"], "Air");
    assert_eq!(found[1]["kind"], "album");

    // The ranges stay limited.
    let (status, _) = f
        .send(
            Method::GET,
            "/api/v1/calendar/discover?kind=album&from=2099-01-01&to=2099-02-01",
            None,
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn discover_lists_upcoming_movies_and_airing_shows() {
    let f = fixture(true).await;
    let (_, movie) = f
        .add(json!({ "library_id": f.movies, "kind": "movie", "provider_id": "603", "search": false }))
        .await;
    let (status, movies) = f
        .send(
            Method::GET,
            "/api/v1/calendar/discover?kind=movie&from=2099-05-01&to=2099-05-07",
            None,
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{movies}");
    assert_eq!(movies[0]["title"], "The Matrix");
    assert_eq!(movies[0]["genres"], json!(["Action"]));
    assert_eq!(movies[0]["wanted_id"], movie["id"]);
    assert!(movies[1]["wanted_id"].is_null());
    let (_, dramas) = f
        .send(
            Method::GET,
            "/api/v1/calendar/discover?kind=movie&from=2099-05-01&to=2099-05-07&genre=drama",
            None,
        )
        .await;
    assert_eq!(dramas.as_array().unwrap().len(), 1);
    assert_eq!(dramas[0]["title"], "Quiet Drama");

    let (_, shows) = f
        .send(
            Method::GET,
            "/api/v1/calendar/discover?kind=show&from=2099-05-10&to=2099-05-11",
            None,
        )
        .await;
    let titles: Vec<&str> = shows
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["title"].as_str().unwrap())
        .collect();
    assert_eq!(
        titles,
        ["Streamer", "New Show", "Breaking Bad"],
        "premieres first, then by popularity"
    );
    assert_eq!(shows[2]["subtitle"], "S03E05 · Episode 5 + 1 more");
    assert_eq!(shows[0]["network"], "Netflix");
    assert_eq!(shows[0]["premiere"], true);
    let (_, netflix) = f
        .send(
            Method::GET,
            "/api/v1/calendar/discover?kind=show&from=2099-05-10&to=2099-05-11&network=netflix",
            None,
        )
        .await;
    assert_eq!(netflix.as_array().unwrap().len(), 1);

    for bad in [
        "kind=show&from=2099-05-01&to=2099-05-20",
        "kind=book&from=2099-05-01&to=2099-05-02",
    ] {
        let (status, _) = f
            .send(
                Method::GET,
                &format!("/api/v1/calendar/discover?{bad}"),
                None,
            )
            .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{bad}");
    }
}

#[tokio::test]
async fn albums_are_found_grabbed_in_the_best_format_and_imported() {
    let f = fixture(false).await;
    let (status, found) = f
        .send(
            Method::GET,
            "/api/v1/discover/search?kind=album&q=sia%201000",
            None,
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{found}");
    assert_eq!(found[0]["provider_id"], "rg-sia");
    assert_eq!(found[0]["artist"], "Sia");

    let album = json!({ "kind": "album", "provider_id": "rg-sia", "library_id": f.shows });
    assert_eq!(
        f.add(album).await.0,
        StatusCode::BAD_REQUEST,
        "albums go in music libraries"
    );
    let (status, entry) = f
        .add(json!({ "kind": "album", "provider_id": "rg-sia", "library_id": f.music }))
        .await;
    assert_eq!(status, StatusCode::CREATED, "{entry}");
    assert_eq!(entry["artist"], "Sia");
    assert_eq!(entry["year"], 2014);

    // "Music: Any": the FLAC beats the MP3, and another artist's album is never taken.
    let downloads = f.downloads().await;
    assert_eq!(downloads.len(), 1, "{downloads:?}");
    assert_eq!(
        downloads[0]["release_title"],
        "Sia - 1000 Forms of Fear (2014) [FLAC]"
    );
    assert_eq!(f.wanted(&entry["id"]).await["status"], "downloading");
    let grabbed = downloads[0]["id"].as_i64().unwrap();
    f.send(
        Method::DELETE,
        &format!("/api/v1/downloads/{grabbed}"),
        None,
    )
    .await;

    let name = "Sia - 1000 Forms of Fear (2014) [FLAC]";
    let id = f
        .finished(
            &entry,
            name,
            None,
            &[
                ("01 - Chandelier.flac", "track one"),
                ("02 - Big Girls Cry.flac", "track two"),
                ("cover.jpg", "cover"),
                ("rip.log", "log"),
            ],
        )
        .await;
    let download = f.import(id).await;
    assert!(download["import_error"].is_null(), "{download}");
    let folder = f
        .folder("music")
        .join("Sia")
        .join("1000 Forms of Fear (2014)");
    // Renamed by the Tracks template (numbers and titles from the file names: no tags here);
    // the cover keeps its name.
    assert_eq!(
        std::fs::read_to_string(folder.join("01 Chandelier.flac")).unwrap(),
        "track one"
    );
    assert!(folder.join("02 Big Girls Cry.flac").exists());
    assert!(folder.join("cover.jpg").exists());
    assert!(!folder.join("rip.log").exists());
    // In FLAC, at the cutoff: it leaves the wanted list.
    let (status, _) = f
        .send(
            Method::GET,
            &format!("/api/v1/wanted/{}", entry["id"]),
            None,
        )
        .await;
    assert_eq!(
        status,
        StatusCode::NOT_FOUND,
        "a finished album leaves the list"
    );

    // Other ways of writing the track numbers give the same names (the first copy's tracks are
    // removed so the new ones take their place; the album wanted again to take them).
    let (status, entry) = f
        .add(json!({ "kind": "album", "provider_id": "rg-sia", "library_id": f.music, "search": false }))
        .await;
    assert_eq!(status, StatusCode::CREATED, "wanted again: {entry}");
    std::fs::remove_file(folder.join("01 Chandelier.flac")).unwrap();
    std::fs::remove_file(folder.join("02 Big Girls Cry.flac")).unwrap();
    let again = f
        .finished(
            &entry,
            "Sia - 1000 Forms of Fear (2014) [FLAC] (another copy)",
            None,
            &[
                ("1-01 - Chandelier.flac", "renamed one"),
                ("02. Big Girls Cry.flac", "renamed two"),
                ("folder.jpg", "cover"),
            ],
        )
        .await;
    let download = f.import(again).await;
    assert!(download["import_error"].is_null(), "{download}");
    assert_eq!(
        std::fs::read_to_string(folder.join("01 Chandelier.flac")).unwrap(),
        "renamed one"
    );
    assert_eq!(
        std::fs::read_to_string(folder.join("02 Big Girls Cry.flac")).unwrap(),
        "renamed two"
    );
    assert!(
        folder.join("folder.jpg").exists(),
        "the cover keeps its name"
    );
}

/// An item straight into a library: `kind`, `title`, and its external ids.
async fn library_item(f: &Fixture, library: i64, kind: &str, title: &str, ids: Value) -> i64 {
    sqlx::query_scalar(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at, external_ids)
         VALUES (?, ?, ?, ?, ?, '2026-01-01T00:00:00Z', ?) RETURNING id",
    )
    .bind(library)
    .bind(kind)
    .bind(title)
    .bind(title)
    .bind(format!("{kind}:{title}"))
    .bind(ids.to_string())
    .fetch_one(&f.state.db)
    .await
    .unwrap()
}

#[tokio::test]
async fn monitored_turns_on_and_off_on_a_movie_and_follows_an_artist() {
    let f = fixture(true).await;
    let movie = library_item(
        &f,
        f.movies,
        "movie",
        "The Matrix",
        json!({ "tmdb": "603" }),
    )
    .await;
    let uri = format!("/api/v1/items/{movie}/monitoring");
    let (status, now) = f.send(Method::GET, &uri, None).await;
    assert_eq!(
        (status, now["monitored"].as_bool()),
        (StatusCode::OK, Some(false))
    );

    // On: a monitored wanted entry in the movie's library.
    let (status, now) = f
        .send(Method::PUT, &uri, Some(json!({ "monitored": true })))
        .await;
    assert_eq!(status, StatusCode::OK, "{now}");
    assert_eq!(now["monitored"], true);
    let entry = f.wanted(&now["wanted_id"]).await;
    assert_eq!(
        (entry["monitor"].as_str(), entry["library_id"].as_i64()),
        (Some("all"), Some(f.movies))
    );

    // Off: the entry stays, not monitored; on again, the same entry.
    let (_, off) = f
        .send(Method::PUT, &uri, Some(json!({ "monitored": false })))
        .await;
    assert_eq!(
        (off["monitored"].as_bool(), &off["wanted_id"]),
        (Some(false), &now["wanted_id"])
    );
    assert_eq!(f.wanted(&now["wanted_id"]).await["monitor"], "none");
    let (_, again) = f
        .send(Method::PUT, &uri, Some(json!({ "monitored": true })))
        .await;
    assert_eq!(
        (again["monitored"].as_bool(), &again["wanted_id"]),
        (Some(true), &now["wanted_id"])
    );

    // Episodes and the like aren't monitored by themselves.
    let episode = library_item(&f, f.shows, "episode", "Pilot", json!({})).await;
    let (status, _) = f
        .send(
            Method::PUT,
            &format!("/api/v1/items/{episode}/monitoring"),
            Some(json!({ "monitored": true })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // An artist: only their album out after they were followed is wanted, in their library.
    let artist = library_item(
        &f,
        f.music,
        "artist",
        "Sia",
        json!({ "musicbrainz": "a-sia" }),
    )
    .await;
    let (status, followed) = f
        .send(
            Method::PUT,
            &format!("/api/v1/items/{artist}/monitoring"),
            Some(json!({ "monitored": true })),
        )
        .await;
    assert_eq!(
        (status, followed["monitored"].as_bool()),
        (StatusCode::OK, Some(true)),
        "{followed}"
    );
    f.state.monitor.wait_idle().await;
    let albums: Vec<(String, i64)> =
        sqlx::query_as("SELECT provider_id, library_id FROM wanted WHERE kind = 'album'")
            .fetch_all(&f.state.db)
            .await
            .unwrap();
    assert_eq!(albums, vec![("rg-sia-next".to_owned(), f.music)]);
    let (_, listed) = f.send(Method::GET, "/api/v1/monitored-artists", None).await;
    assert_eq!(listed[0]["name"], "Sia");
    assert!(listed[0]["checked_at"].is_string(), "checked: {listed}");
    // The artist in the library comes along: their page and picture, on the artist and their album.
    assert_eq!(listed[0]["item_id"], artist, "{listed}");
    assert!(
        listed[0]["poster_url"]
            .as_str()
            .is_some_and(|u| u.starts_with(&format!("/api/v1/items/{artist}/"))),
        "{listed}"
    );
    let (_, wanted) = f.send(Method::GET, "/api/v1/wanted?kind=album", None).await;
    assert_eq!(
        (&wanted[0]["artist"], &wanted[0]["artist_item_id"]),
        (&json!("Sia"), &json!(artist)),
        "{wanted}"
    );
    assert!(wanted[0]["artist_poster_url"].is_string(), "{wanted}");
    let (status, _) = f
        .send(
            Method::DELETE,
            &format!("/api/v1/monitored-artists/{}", listed[0]["id"]),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn an_artist_found_on_musicbrainz_is_followed_from_wanted() {
    let f = fixture(true).await;
    let (status, found) = f
        .send(
            Method::GET,
            "/api/v1/discover/search?kind=artist&q=Sia",
            None,
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{found}");
    assert_eq!(
        (
            &found[0]["provider_id"],
            &found[0]["title"],
            &found[0]["overview"],
            &found[0]["wanted_id"]
        ),
        (
            &json!("a-sia"),
            &json!("Sia"),
            &json!("Australian singer"),
            &Value::Null
        )
    );

    let add = |body: Value| f.send(Method::POST, "/api/v1/monitored-artists", Some(body));
    // Bad choices are refused before anything is asked of MusicBrainz.
    let (status, _) =
        add(json!({ "mbid": "a-sia", "library_id": f.music, "monitor": "some" })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) =
        add(json!({ "mbid": "a-sia", "library_id": f.movies, "monitor": "all" })).await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "a movie library takes no albums"
    );
    let (status, _) =
        add(json!({ "mbid": "a-nobody", "library_id": f.music, "monitor": "all" })).await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    // Every album of theirs joins Wanted, in the music library; the name is MusicBrainz's.
    let (status, artist) =
        add(json!({ "mbid": "a-sia", "library_id": f.music, "monitor": "all" })).await;
    assert_eq!(status, StatusCode::CREATED, "{artist}");
    assert_eq!(
        (&artist["name"], &artist["monitor"]),
        (&json!("Sia"), &json!("all"))
    );
    // Not in the library: no page, no picture.
    assert_eq!(
        (&artist["item_id"], &artist["poster_url"]),
        (&Value::Null, &Value::Null)
    );
    f.state.monitor.wait_idle().await;
    let albums: Vec<(String, i64)> = sqlx::query_as(
        "SELECT provider_id, library_id FROM wanted WHERE kind = 'album' ORDER BY provider_id",
    )
    .fetch_all(&f.state.db)
    .await
    .unwrap();
    assert_eq!(
        albums,
        vec![
            ("rg-sia".to_owned(), f.music),
            ("rg-sia-next".to_owned(), f.music)
        ]
    );

    // Followed once: again is a conflict, and the search says so.
    let (status, _) =
        add(json!({ "mbid": "a-sia", "library_id": f.music, "monitor": "future" })).await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (_, found) = f
        .send(
            Method::GET,
            "/api/v1/discover/search?kind=artist&q=Sia",
            None,
        )
        .await;
    assert_eq!(found[0]["wanted_id"], artist["id"]);
}

#[tokio::test]
async fn items_say_whether_they_are_monitored_to_admins_only() {
    let f = fixture(true).await;
    let watched = library_item(
        &f,
        f.movies,
        "movie",
        "The Matrix",
        json!({ "tmdb": "603" }),
    )
    .await;
    let other = library_item(&f, f.movies, "movie", "Heat", json!({ "tmdb": "949" })).await;
    let artist = library_item(
        &f,
        f.music,
        "artist",
        "Sia",
        json!({ "musicbrainz": "a-sia" }),
    )
    .await;
    for id in [watched, artist] {
        let (status, now) = f
            .send(
                Method::PUT,
                &format!("/api/v1/items/{id}/monitoring"),
                Some(json!({ "monitored": true })),
            )
            .await;
        assert_eq!(status, StatusCode::OK, "{now}");
    }
    let monitored = |items: &Value, id: i64| {
        items["items"]
            .as_array()
            .unwrap()
            .iter()
            .find(|i| i["id"] == id)
            .map(|i| i["monitored"].clone())
            .unwrap()
    };
    let (_, movies) = f
        .send(
            Method::GET,
            &format!("/api/v1/libraries/{}/items", f.movies),
            None,
        )
        .await;
    assert_eq!(monitored(&movies, watched), true, "{movies}");
    assert_eq!(monitored(&movies, other), false);
    let (_, music) = f
        .send(
            Method::GET,
            &format!("/api/v1/libraries/{}/items", f.music),
            None,
        )
        .await;
    assert_eq!(monitored(&music, artist), true);
    let (_, one) = f
        .send(Method::GET, &format!("/api/v1/items/{watched}"), None)
        .await;
    assert_eq!(one["monitored"], true);

    // Unmonitored, it says so.
    f.send(
        Method::PUT,
        &format!("/api/v1/items/{watched}/monitoring"),
        Some(json!({ "monitored": false })),
    )
    .await;
    let (_, movies) = f
        .send(
            Method::GET,
            &format!("/api/v1/libraries/{}/items", f.movies),
            None,
        )
        .await;
    assert_eq!(monitored(&movies, watched), false);

    // Someone who isn't an admin isn't told.
    let (_, user) = create_user(&f.app, &f.token, "sam", "user").await;
    let one = json(
        call(
            &f.app,
            Method::GET,
            &format!("/api/v1/items/{artist}"),
            Some(&user),
            None,
        )
        .await,
    )
    .await;
    assert!(one["monitored"].is_null(), "{one}");
}

#[tokio::test]
async fn discover_reads_tmdb_with_the_servers_key() {
    let f = fixture(true).await;
    let status = json(
        call(
            &f.app,
            Method::GET,
            "/api/v1/tmdb/status",
            Some(&f.token),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(status["available"], true);
    let movie = call(
        &f.app,
        Method::GET,
        "/api/v1/tmdb?path=/movie/603&language=en-US",
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(movie.status(), StatusCode::OK);
    assert_eq!(json(movie).await["title"], "The Matrix");
    // Only Discover's reads, and only for someone signed in.
    let other = call(
        &f.app,
        Method::GET,
        "/api/v1/tmdb?path=/account/1",
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(other.status(), StatusCode::BAD_REQUEST);
    let anonymous = call(
        &f.app,
        Method::GET,
        "/api/v1/tmdb?path=/movie/603",
        None,
        None,
    )
    .await;
    assert_eq!(anonymous.status(), StatusCode::UNAUTHORIZED);

    // Without a key: unavailable.
    let f = fixture(false).await;
    let status = json(
        call(
            &f.app,
            Method::GET,
            "/api/v1/tmdb/status",
            Some(&f.token),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(status["available"], false);
    let movie = call(
        &f.app,
        Method::GET,
        "/api/v1/tmdb?path=/movie/603",
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(movie.status(), StatusCode::NOT_FOUND);
}

/// The apps read MusicBrainz through the server: only its searches and lookups, for someone
/// signed in, each answer kept and shared; busy past the retries is 503.
#[tokio::test]
async fn apps_read_musicbrainz_through_the_server() {
    let f = fixture(false).await;
    let search = "/api/v1/musicbrainz?path=/artist&query=A%20Perfect%20Circle&limit=8";
    for _ in 0..2 {
        let found = call(&f.app, Method::GET, search, Some(&f.token), None).await;
        assert_eq!(found.status(), StatusCode::OK);
        assert_eq!(json(found).await["artists"][0]["name"], "A Perfect Circle");
    }
    assert_eq!(CIRCLE_SEARCHES.load(std::sync::atomic::Ordering::SeqCst), 1);
    // MusicBrainz has nothing there: null, not an error.
    let missing = call(
        &f.app,
        Method::GET,
        "/api/v1/musicbrainz?path=/artist/00000000-0000-0000-0000-000000000000&inc=genres",
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(missing.status(), StatusCode::OK);
    assert_eq!(json(missing).await, Value::Null);
    let busy = call(
        &f.app,
        Method::GET,
        "/api/v1/musicbrainz?path=/release&release-group=078a9376-3c04-4280-b7d7-b20e158f345d",
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(busy.status(), StatusCode::SERVICE_UNAVAILABLE);
    for refused in [
        "/api/v1/musicbrainz?path=/collection",
        "/api/v1/musicbrainz?path=/artist&query=x&client=y",
    ] {
        let response = call(&f.app, Method::GET, refused, Some(&f.token), None).await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{refused}");
    }
    let anonymous = call(&f.app, Method::GET, search, None, None).await;
    assert_eq!(anonymous.status(), StatusCode::UNAUTHORIZED);
}

/// Nothing left to get: a movie below its cutoff stays; a show stays while it runs, or while a
/// monitored episode is missing; ended and complete, it leaves, its files kept.
#[tokio::test]
async fn finished_entries_leave_the_list() {
    let fixture = fixture(true).await;
    let f = &fixture;
    let finish = |entry: &Value| {
        lithium_server::acquire::monitor::finish_if_done(&f.state, entry["id"].as_i64().unwrap())
    };
    let gone = |entry: &Value| {
        let uri = format!("/api/v1/wanted/{}", entry["id"]);
        async move { f.send(Method::GET, &uri, None).await.0 == StatusCode::NOT_FOUND }
    };

    f.library_movie("603", "The.Matrix.1999.720p.HDTV.x264.mkv")
        .await;
    let (_, movie) = f
        .add(json!({ "library_id": f.movies, "kind": "movie", "provider_id": "603", "search": false }))
        .await;
    assert_eq!(movie["status"], "upgradable", "{movie}");
    assert!(!finish(&movie).await.unwrap(), "below the cutoff, it stays");
    assert!(!gone(&movie).await);

    let (_, show) = f
        .add(
            json!({ "library_id": f.shows, "kind": "show", "provider_id": "169", "search": false }),
        )
        .await;
    let id = f
        .finished(
            &show,
            "Breaking.Bad.S01.1080p.WEB",
            Some(1),
            &[
                ("Breaking.Bad.S01E01.mkv", "one"),
                ("Breaking.Bad.S01E02.mkv", "two"),
                ("Breaking.Bad.S01E03.mkv", "three"),
            ],
        )
        .await;
    assert!(f.import(id).await["import_error"].is_null());
    let ended: bool = sqlx::query_scalar("SELECT ended FROM wanted WHERE id = ?")
        .bind(show["id"].as_i64())
        .fetch_one(&f.state.db)
        .await
        .unwrap();
    assert!(!ended, "TVmaze gives it no end");
    assert!(
        !gone(&show).await,
        "a running show stays for its next episodes"
    );

    // Ended, but S02E01 is monitored and missing: it stays until that one is in, or not wanted.
    sqlx::query("UPDATE wanted SET ended = 1 WHERE id = ?")
        .bind(show["id"].as_i64())
        .execute(&f.state.db)
        .await
        .unwrap();
    assert!(!finish(&show).await.unwrap());
    sqlx::query("UPDATE wanted_episodes SET monitored = 0 WHERE wanted_id = ? AND season = 2")
        .bind(show["id"].as_i64())
        .execute(&f.state.db)
        .await
        .unwrap();
    assert!(finish(&show).await.unwrap());
    assert!(gone(&show).await, "ended and complete, it leaves");
    let season = f.folder("shows").join("Breaking Bad").join("Season 01");
    assert!(season.join("E01 Pilot.mkv").exists(), "its files stay");
    let download = f
        .downloads()
        .await
        .into_iter()
        .find(|d| d["id"] == id)
        .unwrap();
    assert_eq!(
        download["wanted_id"],
        Value::Null,
        "its download stays, unlinked"
    );
}

#[tokio::test]
async fn an_artist_asked_for_is_followed_once_accepted() {
    let f = fixture(true).await;
    let (_, ana) = create_user(&f.app, &f.token, "ana", "user").await;
    let as_ana = |method: Method, uri: &str, body: Option<Value>| {
        let (app, uri) = (f.app.clone(), uri.to_owned());
        let token = ana.clone();
        async move {
            let response = call(&app, method, &uri, Some(&token), body).await;
            let status = response.status();
            let text = common::text(response).await;
            (
                status,
                serde_json::from_str::<Value>(&text).unwrap_or(Value::Null),
            )
        }
    };
    let (status, found) = as_ana(
        Method::GET,
        "/api/v1/requests/search?kind=artist&q=Sia",
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{found}");
    assert_eq!(
        (
            &found[0]["provider_id"],
            &found[0]["title"],
            &found[0]["wanted"]
        ),
        (&json!("a-sia"), &json!("Sia"), &json!(false))
    );
    let (status, _) = as_ana(
        Method::GET,
        "/api/v1/requests/search?kind=planet&q=Sia",
        None,
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let ask = |provider_id: &str| {
        as_ana(
            Method::POST,
            "/api/v1/requests",
            Some(json!({ "kind": "artist", "provider_id": provider_id })),
        )
    };
    let (status, _) = ask("a-nobody").await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "MusicBrainz has no such artist"
    );
    // It waits for an admin: nobody is followed yet.
    let (status, asked) = ask("a-sia").await;
    assert_eq!(status, StatusCode::CREATED, "{asked}");
    assert_eq!(
        (&asked["kind"], &asked["title"], &asked["state"]),
        (&json!("artist"), &json!("Sia"), &json!("pending"))
    );
    let (status, _) = ask("a-sia").await;
    assert_eq!(status, StatusCode::CONFLICT, "asked for already");
    let followed = || async {
        sqlx::query_as::<_, (String, String, i64)>(
            "SELECT mbid, monitor, library_id FROM monitored_artists",
        )
        .fetch_all(&f.state.db)
        .await
        .unwrap()
    };
    assert!(followed().await.is_empty());

    // Accepted: the artist is followed in the music library, as the admin chose.
    let accept = format!("/api/v1/requests/{}/accept", asked["id"]);
    let (status, _) = f
        .send(Method::POST, &accept, Some(json!({ "monitor": "none" })))
        .await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "an artist is followed for all or future albums"
    );
    let (status, accepted) = f
        .send(Method::POST, &accept, Some(json!({ "monitor": "future" })))
        .await;
    assert_eq!(status, StatusCode::OK, "{accepted}");
    assert_eq!(accepted["state"], "accepted");
    assert_eq!(
        followed().await,
        vec![("a-sia".to_owned(), "future".to_owned(), f.music)]
    );
    f.state.monitor.wait_idle().await;

    // Someone asking for an artist already followed is accepted at once.
    let (_, ben) = create_user(&f.app, &f.token, "ben", "user").await;
    let response = call(
        &f.app,
        Method::POST,
        "/api/v1/requests",
        Some(&ben),
        Some(json!({ "kind": "artist", "provider_id": "a-sia" })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::CREATED);
    assert_eq!(json(response).await["state"], "accepted");
    let (_, found) = as_ana(
        Method::GET,
        "/api/v1/requests/search?kind=artist&q=Sia",
        None,
    )
    .await;
    assert_eq!(found[0]["wanted"], true);
}

/// A Plex server as far as the rescan reads it: a Movies library at `movies` (a second one elsewhere,
/// and a show library), recording each refresh asked, with the token that asked.
async fn plex(movies: &str) -> (String, std::sync::Arc<std::sync::Mutex<Vec<String>>>) {
    use axum::extract::RawQuery;
    use axum::http::{HeaderMap, Uri};
    let asked = std::sync::Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
    let sections = json!({ "MediaContainer": { "Directory": [
        { "key": "1", "type": "movie", "title": "Movies", "Location": [{ "path": movies }] },
        { "key": "2", "type": "movie", "title": "Classics", "Location": [{ "path": "/plex/classics" }] },
        { "key": "3", "type": "show", "title": "Shows", "Location": [{ "path": "/plex/shows" }] },
    ] } });
    let record = asked.clone();
    let app = Router::new()
        .route(
            "/library/sections",
            get(move || async move { axum::Json(sections) }),
        )
        .route(
            "/library/sections/{key}/refresh",
            get(
                move |uri: Uri, headers: HeaderMap, RawQuery(_): RawQuery| async move {
                    let token = headers
                        .get("x-plex-token")
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or_default();
                    record.lock().unwrap().push(format!("{token} {uri}"));
                },
            ),
        );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(axum::serve(listener, app).into_future());
    (url, asked)
}

impl Fixture {
    /// A Plex connection: the server's (`owner` None) or a person's own, with `options`.
    async fn connect_plex(&self, url: &str, token: &str, owner: Option<i64>, options: Value) {
        sqlx::query(
            "INSERT INTO app_connections (kind, name, url, secret, options, created_at, owner_user_id)
             VALUES ('plex', 'Claudy', ?, ?, ?, '2026-01-01', ?)",
        )
        .bind(url)
        .bind(self.state.shares.secrets.seal(token).unwrap())
        .bind(options.to_string())
        .bind(owner)
        .execute(&self.state.db)
        .await
        .unwrap();
    }

    /// The Matrix, downloaded and imported: the download as Downloads shows it.
    async fn import_matrix(&self) -> Value {
        let (_, movie) = self
            .add(json!({ "library_id": self.movies, "kind": "movie", "provider_id": "603", "search": false }))
            .await;
        let name = "The.Matrix.1999.1080p.BluRay.x264-GRP";
        let id = self
            .finished(&movie, name, None, &[(&format!("{name}.mkv"), "the movie")])
            .await;
        self.import(id).await
    }
}

/// What Plex was asked once the rescan (which doesn't hold up the import) had its time.
async fn asked_of(
    asked: &std::sync::Arc<std::sync::Mutex<Vec<String>>>,
    expect: usize,
) -> Vec<String> {
    for _ in 0..50 {
        if asked.lock().unwrap().len() >= expect {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    // A moment more: nothing else comes.
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    asked.lock().unwrap().clone()
}

#[tokio::test]
async fn an_import_asks_the_servers_plex_to_rescan() {
    // Plex sees the same folders: the movie's folder alone, in its library.
    let f = fixture(true).await;
    let movies = f.folder("movies");
    let (url, asked) = plex(movies.to_str().unwrap()).await;
    f.connect_plex(&url, "server-token", None, json!({})).await;
    // A person's own Plex is never asked.
    create_user(&f.app, &f.token, "sam", "user").await;
    let sam: i64 = sqlx::query_scalar("SELECT id FROM users WHERE username = 'sam'")
        .fetch_one(&f.state.db)
        .await
        .unwrap();
    f.connect_plex(&url, "sam-token", Some(sam), json!({}))
        .await;
    assert!(f.import_matrix().await["import_error"].is_null());
    let folder = movies.join("The Matrix (1999)");
    let mut expected = reqwest::Url::parse("http://x/library/sections/1/refresh").unwrap();
    expected
        .query_pairs_mut()
        .append_pair("path", folder.to_str().unwrap());
    let path = format!("{}?{}", expected.path(), expected.query().unwrap());
    assert_eq!(asked_of(&asked, 1).await, [format!("server-token {path}")]);

    // Plex sees other paths: every movie library, in full; not the shows.
    let f = fixture(true).await;
    let (url, asked) = plex("/plex/movies").await;
    f.connect_plex(&url, "server-token", None, json!({})).await;
    assert!(f.import_matrix().await["import_error"].is_null());
    assert_eq!(
        asked_of(&asked, 2).await,
        [
            "server-token /library/sections/1/refresh",
            "server-token /library/sections/2/refresh"
        ]
    );

    // The option off: nothing.
    let f = fixture(true).await;
    let (url, asked) = plex(f.folder("movies").to_str().unwrap()).await;
    f.connect_plex(&url, "server-token", None, json!({ "rescan": false }))
        .await;
    assert!(f.import_matrix().await["import_error"].is_null());
    assert!(asked_of(&asked, 1).await.is_empty());

    // Plex down: the import still succeeds.
    let f = fixture(true).await;
    f.connect_plex("http://127.0.0.1:9", "server-token", None, json!({}))
        .await;
    let download = f.import_matrix().await;
    assert!(download["import_error"].is_null(), "{download}");
    assert!(download["imported_at"].is_string());
}
