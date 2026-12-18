//! Casting to DLNA renderers, against a fake TV: an HTTP device description and SOAP endpoints.

use crate::common;
use crate::events::{connect, next_json, serve};

use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::Router;
use axum::http::{HeaderMap, Method, StatusCode};
use axum::routing::{get, post};
use lithium_server::dlna::Dlna;
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};

/// What the fake TV was asked, and what it reports.
#[derive(Default)]
struct Tv {
    calls: Vec<(String, String)>,
    transport: String,
    position: f64,
    refuse: bool,
}

const DESCRIPTION: &str = r#"<?xml version="1.0"?>
<root xmlns="urn:schemas-upnp-org:device-1-0"><device>
<deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType>
<friendlyName>[TV] Living room</friendlyName><UDN>uuid:fake-tv</UDN>
<serviceList>
<service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>/av</controlURL></service>
<service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>/rc</controlURL></service>
<service><serviceType>urn:schemas-upnp-org:service:ConnectionManager:1</serviceType><controlURL>/cm</controlURL></service>
</serviceList></device></root>"#;

fn answer(action: &str, fields: &str) -> String {
    format!(
        "<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\"><s:Body><u:{action}Response xmlns:u=\"urn:schemas-upnp-org:service:AVTransport:1\">{fields}</u:{action}Response></s:Body></s:Envelope>"
    )
}

/// Starts the fake TV; returns its description URL and its state.
async fn fake_tv() -> (String, Arc<Mutex<Tv>>) {
    fake_renderer(
        DESCRIPTION.into(),
        "http-get:*:video/mp4:*,http-get:*:video/mp2t:*",
        None,
    )
    .await
}

/// Starts a fake renderer: its description, what it declares, and the Sonos groups it reports
/// (`ZoneGroupState`'s XML). Returns its description URL and its state.
async fn fake_renderer(
    description: String,
    sink: &'static str,
    zones: Option<String>,
) -> (String, Arc<Mutex<Tv>>) {
    let tv = Arc::new(Mutex::new(Tv {
        transport: "NO_MEDIA_PRESENT".into(),
        ..Tv::default()
    }));
    let shared = Arc::clone(&tv);
    let soap = move |headers: HeaderMap, body: String| {
        let tv = Arc::clone(&shared);
        let zones = zones.clone();
        async move {
            let action = headers["soapaction"]
                .to_str()
                .unwrap()
                .trim_matches('"')
                .rsplit('#')
                .next()
                .unwrap()
                .to_owned();
            let mut tv = tv.lock().unwrap();
            tv.calls.push((action.clone(), body));
            let fields = match action.as_str() {
                "SetAVTransportURI" if tv.refuse => {
                    let fault = "<s:Envelope><s:Body><s:Fault><detail><UPnPError><errorCode>714</errorCode><errorDescription>Illegal MIME-type</errorDescription></UPnPError></detail></s:Fault></s:Body></s:Envelope>";
                    return (StatusCode::INTERNAL_SERVER_ERROR, fault.to_owned());
                }
                "SetAVTransportURI" => {
                    tv.transport = "STOPPED".into();
                    tv.position = 0.0;
                    String::new()
                }
                "Play" => {
                    tv.transport = "PLAYING".into();
                    String::new()
                }
                "Pause" => {
                    tv.transport = "PAUSED_PLAYBACK".into();
                    String::new()
                }
                "Stop" => {
                    tv.transport = "STOPPED".into();
                    String::new()
                }
                "GetPositionInfo" => {
                    let s = tv.position as u64;
                    format!(
                        "<RelTime>0:{:02}:{:02}</RelTime><TrackDuration>NOT_IMPLEMENTED</TrackDuration>",
                        s / 60,
                        s % 60
                    )
                }
                "GetTransportInfo" => format!(
                    "<CurrentTransportState>{}</CurrentTransportState>",
                    tv.transport
                ),
                "GetVolume" => "<CurrentVolume>40</CurrentVolume>".into(),
                "GetProtocolInfo" => format!("<Source></Source><Sink>{sink}</Sink>"),
                "GetZoneGroupState" => format!(
                    "<ZoneGroupState>{}</ZoneGroupState>",
                    lithium_server::dlna::escape(zones.as_deref().unwrap_or_default())
                ),
                _ => String::new(),
            };
            (StatusCode::OK, answer(&action, &fields))
        }
    };
    let app = Router::new()
        .route("/dmr", get(move || async move { description }))
        .route("/av", post(soap.clone()))
        .route("/rc", post(soap.clone()))
        .route("/zgt", post(soap.clone()))
        .route("/cm", post(soap));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(axum::serve(listener, app).into_future());
    (format!("http://{addr}/dmr"), tv)
}

/// `method uri` as `token`, sent to a LAN address of the server.
async fn call(
    app: &Router,
    method: Method,
    uri: &str,
    token: &str,
    body: Option<Value>,
) -> StatusCode {
    use tower::ServiceExt;
    let request = axum::http::Request::builder()
        .method(method)
        .uri(uri)
        .header("host", "10.0.0.5:8096")
        .header("authorization", format!("Bearer {token}"))
        .header("content-type", "application/json")
        .body(axum::body::Body::from(
            body.map(|b| b.to_string()).unwrap_or_default(),
        ))
        .unwrap();
    app.clone().oneshot(request).await.unwrap().status()
}

fn actions(tv: &Arc<Mutex<Tv>>) -> Vec<String> {
    tv.lock()
        .unwrap()
        .calls
        .iter()
        .map(|(a, _)| a.clone())
        .collect()
}

async fn progress(state: &AppState, user: &str, item: i64) -> Option<f64> {
    sqlx::query_scalar(
        // The play history: a few seconds is a look, which keeps no resume position.
        "SELECT p.last_position FROM plays p JOIN users u ON u.id = p.user_id WHERE u.username = ? AND p.item_id = ?
         ORDER BY p.id DESC LIMIT 1",
    )
    .bind(user)
    .bind(item)
    .fetch_optional(&state.db)
    .await
    .unwrap()
}

#[tokio::test]
async fn renderers_are_found_and_leave() {
    let (state, _dir) = common::state().await;
    let mut state = state;
    state.dlna = Arc::new(Dlna::new(true));
    let app = build_router(state.clone(), None);
    let owner = common::setup_owner(&app).await;
    let (location, _tv) = fake_tv().await;

    let id = state.dlna.add_location(&location).await.unwrap().unwrap();
    assert!(id < 0, "DLNA ids never equal a device session's");
    let listed = common::json(
        common::call(
            &app,
            Method::GET,
            "/api/v1/cast/receivers",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(listed[0]["name"], "[TV] Living room");
    assert_eq!(listed[0]["kind"], "dlna");
    assert_eq!(listed[0]["id"], id);
    assert!(state.dlna.get(id).unwrap().declares("video/mp2t"));

    // It says goodbye: gone. Back again: the same id.
    let bye = "NOTIFY * HTTP/1.1\r\nNT: urn:schemas-upnp-org:device:MediaRenderer:1\r\nNTS: ssdp:byebye\r\nUSN: uuid:fake-tv::urn:schemas-upnp-org:device:MediaRenderer:1\r\n\r\n";
    assert!(state.dlna.handle_ssdp(bye).is_none());
    assert!(state.dlna.list().is_empty());
    assert_eq!(state.dlna.add_location(&location).await.unwrap(), Some(id));

    // The server only talks to LAN addresses: a loopback location is ignored outside tests.
    let strict = Dlna::new(false);
    assert_eq!(strict.add_location(&location).await.unwrap(), None);
}

#[tokio::test]
async fn a_cast_tv_plays_reports_and_obeys_for_its_caster() {
    crate::common::keep_progress_of_short_films();
    let media = tempfile::tempdir().unwrap();
    if !crate::transcode::sample_mkv(&media.path().join("Test Pattern (2024).mkv")) {
        return;
    }
    let (state, _dir) = common::state().await;
    let mut state = state;
    state.dlna = Arc::new(Dlna::new(true));
    let server = serve(state.clone()).await;
    let app = build_router(state.clone(), None);
    let owner = server.1.clone();
    let library = common::create_library(&app, &owner, "movies", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let item: i64 = sqlx::query_scalar("SELECT id FROM items WHERE kind = 'movie'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let (location, tv) = fake_tv().await;
    let id = state.dlna.add_location(&location).await.unwrap().unwrap();
    let mut phone = connect(&server).await;
    next_json(&mut phone).await;

    // A TV that refuses the file: the caster hears why.
    tv.lock().unwrap().refuse = true;
    let play = format!("/api/v1/cast/{id}/play");
    let status = call(
        &app,
        Method::POST,
        &play,
        &owner,
        Some(json!({ "item_id": item, "start": 1.0 })),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_GATEWAY);
    tv.lock().unwrap().refuse = false;

    // Cast from 1 s: the TV gets the LAN stream and the title, and plays it.
    let status = call(
        &app,
        Method::POST,
        &play,
        &owner,
        Some(json!({ "item_id": item, "start": 1.0 })),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let set = tv
        .lock()
        .unwrap()
        .calls
        .iter()
        .rev()
        .find(|(a, _)| a == "SetAVTransportURI")
        .unwrap()
        .1
        .clone();
    assert!(
        set.contains("<CurrentURI>http://10.0.0.5:8096/api/v1/playback/"),
        "{set}"
    );
    assert!(set.contains("stream.ts</CurrentURI>"), "{set}");
    assert!(set.contains("Test Pattern"), "{set}");
    assert!(
        actions(&tv).ends_with(&["SetAVTransportURI".into(), "Play".into()]),
        "{:?}",
        actions(&tv)
    );

    // The TV is 1 s in (2 s in the file): the phone hears it, and it's the owner's progress.
    tv.lock().unwrap().position = 1.0;
    let heard = loop {
        let event = next_json(&mut phone).await;
        if event["type"] == "cast.state" {
            break event;
        }
    };
    assert_eq!(heard["data"]["receiver"], id);
    assert_eq!(heard["data"]["state"]["position"], 2.0);
    assert_eq!(heard["data"]["state"]["volume"], 0.4);
    assert_eq!(progress(&state, "owner", item).await, Some(2.0));

    // Pause from the phone; Robin can't.
    let control = format!("/api/v1/cast/{id}/control");
    assert_eq!(
        call(
            &app,
            Method::POST,
            &control,
            &owner,
            Some(json!({ "action": "pause" }))
        )
        .await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(tv.lock().unwrap().transport, "PAUSED_PLAYBACK");
    let (_, robin) = common::create_user(&app, &owner, "robin", "user").await;
    assert_eq!(
        call(
            &app,
            Method::POST,
            &control,
            &robin,
            Some(json!({ "action": "play" }))
        )
        .await,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        call(
            &app,
            Method::POST,
            &control,
            &owner,
            Some(json!({ "action": "volume", "value": 0.25 }))
        )
        .await,
        StatusCode::NO_CONTENT
    );
    let volume = tv
        .lock()
        .unwrap()
        .calls
        .iter()
        .rev()
        .find(|(a, _)| a == "SetVolume")
        .unwrap()
        .1
        .clone();
    assert!(
        volume.contains("<DesiredVolume>25</DesiredVolume>"),
        "{volume}"
    );

    // Seeking a conversion starts it again from there.
    let before = actions(&tv)
        .iter()
        .filter(|a| *a == "SetAVTransportURI")
        .count();
    assert_eq!(
        call(
            &app,
            Method::POST,
            &control,
            &owner,
            Some(json!({ "action": "seek", "value": 0.5 }))
        )
        .await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        actions(&tv)
            .iter()
            .filter(|a| *a == "SetAVTransportURI")
            .count(),
        before + 1
    );

    // Stop: the TV stops, the cast ends, the phone is told.
    tv.lock().unwrap().position = 1.0;
    tokio::time::sleep(Duration::from_millis(1500)).await;
    assert_eq!(
        call(
            &app,
            Method::POST,
            &control,
            &owner,
            Some(json!({ "action": "stop" }))
        )
        .await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(tv.lock().unwrap().transport, "STOPPED");
    assert_eq!(progress(&state, "owner", item).await, Some(1.5));
    let stopped = loop {
        let event = next_json(&mut phone).await;
        if event["type"] == "cast.state" && event["data"]["state"]["stopped"] == true {
            break event;
        }
    };
    assert_eq!(stopped["data"]["receiver"], id);
    assert_eq!(
        call(
            &app,
            Method::POST,
            &control,
            &owner,
            Some(json!({ "action": "play" }))
        )
        .await,
        StatusCode::NOT_FOUND
    );
}

/// What `SetAVTransportURI` was last sent: the URI and the DIDL metadata, unescaped once.
fn last_set(tv: &Arc<Mutex<Tv>>) -> (String, String) {
    let body = tv
        .lock()
        .unwrap()
        .calls
        .iter()
        .rev()
        .find(|(a, _)| a == "SetAVTransportURI")
        .expect("SetAVTransportURI sent")
        .1
        .clone();
    let field = |name: &str| {
        let start = body.find(&format!("<{name}>")).unwrap() + name.len() + 2;
        let end = body.find(&format!("</{name}>")).unwrap();
        body[start..end]
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&apos;", "'")
            .replace("&amp;", "&")
    };
    (field("CurrentURI"), field("CurrentURIMetaData"))
}

fn count(tv: &Arc<Mutex<Tv>>, action: &str) -> usize {
    actions(tv).iter().filter(|a| *a == action).count()
}

/// A music library (Daft & Punk / Rock & <Roll>, three FLAC tracks of 200 s, the third in Ogg)
/// and a movie, made with SQL: each file's media info is known, so nothing is read.
async fn music(state: &AppState) -> (Vec<i64>, i64) {
    let library = async |kind: &str| -> (i64, i64) {
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO libraries (name, kind, created_at, last_scan_at)
             VALUES (?1, ?1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z') RETURNING id",
        )
        .bind(kind)
        .fetch_one(&state.db)
        .await
        .unwrap();
        let folder: i64 = sqlx::query_scalar(
            "INSERT INTO library_folders (library_id, path) VALUES (?, ?) RETURNING id",
        )
        .bind(id)
        .bind(format!("/media/{kind}"))
        .fetch_one(&state.db)
        .await
        .unwrap();
        (id, folder)
    };
    let item = async |library: i64, parent: Option<i64>, kind: &str, title: &str, n: i64| -> i64 {
        sqlx::query_scalar(
            "INSERT INTO items (library_id, parent_id, kind, title, sort_title, match_key, metadata_status, added_at, index_number)
             VALUES (?, ?, ?, ?, ?, ?, 'matched', '2026-01-01T00:00:00Z', ?) RETURNING id",
        )
        .bind(library)
        .bind(parent)
        .bind(kind)
        .bind(title)
        .bind(title)
        .bind(format!("{kind}:{title}"))
        .bind(n)
        .fetch_one(&state.db)
        .await
        .unwrap()
    };
    let file = async |(library, folder): (i64, i64), item: i64, path: &str, probe: Value| {
        sqlx::query(
            "INSERT INTO media_files (item_id, library_id, folder_id, path, size, modified_at, added_at, probe)
             VALUES (?, ?, ?, ?, 1000, 0, '2026-01-01T00:00:00Z', ?)",
        )
        .bind(item)
        .bind(library)
        .bind(folder)
        .bind(path)
        .bind(probe.to_string())
        .execute(&state.db)
        .await
        .unwrap();
    };
    let song = |container: &str, codec: &str| {
        json!({ "container": container, "duration": 200.0, "bitrate": 900000, "video": [], "subtitles": [],
                "audio": [{ "index": 0, "codec": codec, "channels": 2, "sample_rate": 44100, "language": null, "title": null, "default": true }] })
    };
    let songs = library("music").await;
    let artist = item(songs.0, None, "artist", "Daft & Punk", 0).await;
    let album = item(songs.0, Some(artist), "album", "Rock & <Roll>", 0).await;
    let mut tracks = Vec::new();
    for (n, (title, path, probe)) in [
        (
            "One More Time",
            "/media/music/01.flac",
            song("flac", "flac"),
        ),
        ("Aerodynamic", "/media/music/02.flac", song("flac", "flac")),
        ("Digital Love", "/media/music/03.ogg", song("ogg", "vorbis")),
    ]
    .into_iter()
    .enumerate()
    {
        let track = item(songs.0, Some(album), "track", title, n as i64 + 1).await;
        file(songs, track, path, probe).await;
        tracks.push(track);
    }
    let movies = library("movies").await;
    let movie = item(movies.0, None, "movie", "Paddington", 0).await;
    let film = json!({ "container": "mp4", "duration": 600.0, "bitrate": 4000000, "subtitles": [],
        "video": [{ "index": 0, "codec": "h264", "profile": null, "width": 1920, "height": 1080, "frame_rate": 24.0, "bit_depth": 8, "hdr": null }],
        "audio": [{ "index": 1, "codec": "aac", "channels": 2, "sample_rate": 48000, "language": null, "title": null, "default": true }] });
    file(movies, movie, "/media/movies/Paddington.mp4", film).await;
    (tracks, movie)
}

/// A speaker's description: AVTransport, RenderingControl, ConnectionManager.
fn speaker_description(udn: &str, name: &str) -> String {
    DESCRIPTION
        .replace("[TV] Living room", name)
        .replace("uuid:fake-tv", udn)
}

/// A Sonos player's description: the root ZonePlayer (room, groups) and its embedded renderer.
fn sonos_description(player: &str, room: &str) -> String {
    format!(
        r#"<?xml version="1.0"?>
<root xmlns="urn:schemas-upnp-org:device-1-0"><device>
<deviceType>urn:schemas-upnp-org:device:ZonePlayer:1</deviceType>
<friendlyName>Sonos One</friendlyName><roomName>{room}</roomName><UDN>uuid:{player}</UDN>
<serviceList><service><serviceType>urn:schemas-upnp-org:service:ZoneGroupTopology:1</serviceType><controlURL>/zgt</controlURL></service></serviceList>
<deviceList><device><deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType><UDN>uuid:{player}_MR</UDN>
<serviceList>
<service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>/rc</controlURL></service>
<service><serviceType>urn:schemas-upnp-org:service:ConnectionManager:1</serviceType><controlURL>/cm</controlURL></service>
<service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>/av</controlURL></service>
</serviceList></device></deviceList></device></root>"#
    )
}

const SONOS_SINK: &str = "http-get:*:audio/flac:*,http-get:*:audio/mpeg:*,http-get:*:audio/mp4:*";

/// `method uri` as `token` from a LAN address, with its problem's text.
async fn call_text(
    app: &Router,
    method: Method,
    uri: &str,
    token: &str,
    body: Value,
) -> (StatusCode, String) {
    use tower::ServiceExt;
    let request = axum::http::Request::builder()
        .method(method)
        .uri(uri)
        .header("host", "10.0.0.5:8096")
        .header("authorization", format!("Bearer {token}"))
        .header("content-type", "application/json")
        .body(axum::body::Body::from(body.to_string()))
        .unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    let status = response.status();
    (status, common::text(response).await)
}

async fn cast_state(phone: &mut crate::events::Client, done: impl Fn(&Value) -> bool) -> Value {
    loop {
        let event = next_json(phone).await;
        if event["type"] == "cast.state" && done(&event["data"]) {
            return event["data"].clone();
        }
    }
}

#[tokio::test]
async fn music_plays_as_music_on_speakers_and_video_does_not() {
    let (state, _dir) = common::state().await;
    let mut state = state;
    state.dlna = Arc::new(Dlna::new(true));
    let app = build_router(state.clone(), None);
    let owner = common::setup_owner(&app).await;
    let (tracks, movie) = music(&state).await;
    let (flac_at, flac) = fake_renderer(
        speaker_description("uuid:flac", "Bedroom speaker"),
        "http-get:*:audio/x-flac:*,http-get:*:audio/mpeg:*",
        None,
    )
    .await;
    let (mp3_at, mp3) = fake_renderer(
        speaker_description("uuid:mp3", "Old speaker"),
        "http-get:*:audio/mpeg:*",
        None,
    )
    .await;
    let flac_id = state.dlna.add_location(&flac_at).await.unwrap().unwrap();
    let mp3_id = state.dlna.add_location(&mp3_at).await.unwrap().unwrap();
    let (tv_at, _tv) = fake_tv().await;
    let tv_id = state.dlna.add_location(&tv_at).await.unwrap().unwrap();

    // Speakers are speakers; the TV stays a TV.
    let listed = common::json(
        common::call(
            &app,
            Method::GET,
            "/api/v1/cast/receivers",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    let kind = |id: i64| {
        listed
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["id"] == id)
            .unwrap()["kind"]
            .clone()
    };
    assert_eq!(kind(flac_id), "speaker");
    assert_eq!(kind(mp3_id), "speaker");
    assert_eq!(kind(tv_id), "dlna");

    // A FLAC file to a FLAC speaker: the file itself, as the type it declared, with its names.
    let (status, text) = call_text(
        &app,
        Method::POST,
        &format!("/api/v1/cast/{flac_id}/play"),
        &owner,
        json!({ "item_id": tracks[0] }),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{text}");
    let (uri, didl) = last_set(&flac);
    assert!(
        uri.starts_with("http://10.0.0.5:8096/api/v1/playback/"),
        "{uri}"
    );
    assert!(uri.ends_with("/file.flac"), "{uri}");
    for part in [
        "<dc:title>One More Time</dc:title>",
        "<upnp:artist>Daft &amp; Punk</upnp:artist>",
        "<upnp:album>Rock &amp; &lt;Roll&gt;</upnp:album>",
        "<upnp:class>object.item.audioItem.musicTrack</upnp:class>",
        "protocolInfo=\"http-get:*:audio/x-flac:",
        "duration=\"0:03:20.000\"",
    ] {
        assert!(didl.contains(part), "{part} in {didl}");
    }
    // The cover: readable without signing in, through the session.
    let cover = didl
        .split("<upnp:albumArtURI>")
        .nth(1)
        .and_then(|rest| rest.split("</upnp:albumArtURI>").next())
        .unwrap()
        .to_owned();
    let session = uri.rsplit('/').nth(1).unwrap();
    assert_eq!(
        cover,
        format!("http://10.0.0.5:8096/api/v1/playback/{session}/poster.jpg")
    );

    // Ogg, which it doesn't declare: converted to FLAC.
    let (status, _) = call_text(
        &app,
        Method::POST,
        &format!("/api/v1/cast/{flac_id}/play"),
        &owner,
        json!({ "item_id": tracks[2] }),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (uri, didl) = last_set(&flac);
    assert!(uri.ends_with("/stream.flac"), "{uri}");
    assert!(
        didl.contains("http-get:*:audio/x-flac:DLNA.ORG_OP=00"),
        "{didl}"
    );

    // An MP3-only speaker: an MP3 stream.
    let (status, _) = call_text(
        &app,
        Method::POST,
        &format!("/api/v1/cast/{mp3_id}/play"),
        &owner,
        json!({ "item_id": tracks[0] }),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (uri, didl) = last_set(&mp3);
    assert!(uri.ends_with("/stream.mp3"), "{uri}");
    assert!(didl.contains("http-get:*:audio/mpeg:"), "{didl}");

    // A movie to a speaker: refused, saying why; nothing sent.
    let before = count(&mp3, "SetAVTransportURI");
    let (status, text) = call_text(
        &app,
        Method::POST,
        &format!("/api/v1/cast/{mp3_id}/play"),
        &owner,
        json!({ "item_id": movie }),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(
        text.contains("Old speaker is a speaker: it plays music only"),
        "{text}"
    );
    assert_eq!(count(&mp3, "SetAVTransportURI"), before);

    // A queue goes to DLNA renderers only, and holds what it says.
    let (status, _) = call_text(
        &app,
        Method::POST,
        &format!("/api/v1/cast/{flac_id}/play"),
        &owner,
        json!({ "item_id": tracks[0], "queue": { "items": [tracks[1], tracks[0]], "index": 0 } }),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn a_queue_plays_through_and_obeys_next_previous_and_jump() {
    let (state, _dir) = common::state().await;
    let mut state = state;
    state.dlna = Arc::new(Dlna::new(true));
    let server = serve(state.clone()).await;
    let app = build_router(state.clone(), None);
    let owner = server.1.clone();
    let (tracks, _) = music(&state).await;
    let (location, speaker) = fake_renderer(
        speaker_description("uuid:kitchen", "Kitchen"),
        SONOS_SINK,
        None,
    )
    .await;
    let id = state.dlna.add_location(&location).await.unwrap().unwrap();
    let mut phone = connect(&server).await;
    next_json(&mut phone).await;

    let (status, text) = call_text(
        &app,
        Method::POST,
        &format!("/api/v1/cast/{id}/play"),
        &owner,
        json!({ "item_id": tracks[0], "queue": { "items": tracks, "index": 0 } }),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{text}");
    let heard = cast_state(&mut phone, |_| true).await;
    assert_eq!(
        (heard["item_id"].as_i64(), heard["index"].as_i64()),
        (Some(tracks[0]), Some(0))
    );

    // Near the end, then stopped: the end of the track. The next one plays, and the first was played.
    speaker.lock().unwrap().position = 198.0;
    cast_state(&mut phone, |d| d["state"]["position"] == 198.0).await;
    speaker.lock().unwrap().transport = "STOPPED".into();
    let heard = cast_state(&mut phone, |d| d["index"] == 1).await;
    assert_eq!(heard["item_id"], tracks[1]);
    assert!(
        last_set(&speaker)
            .1
            .contains("<dc:title>Aerodynamic</dc:title>")
    );
    assert_eq!(speaker.lock().unwrap().transport, "PLAYING");
    let played: i64 =
        sqlx::query_scalar("SELECT play_count FROM user_item_state WHERE item_id = ?")
            .bind(tracks[0])
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert_eq!(played, 1);

    // Transitioning (buffering) for a while: not an end.
    let sent = count(&speaker, "SetAVTransportURI");
    speaker.lock().unwrap().transport = "TRANSITIONING".into();
    tokio::time::sleep(Duration::from_millis(2500)).await;
    speaker.lock().unwrap().transport = "PLAYING".into();
    assert_eq!(count(&speaker, "SetAVTransportURI"), sent);
    assert!(
        state.receivers.dlna.playing(id).is_some(),
        "the cast goes on"
    );

    // Next, Previous, a jump; past the end is refused.
    let control = format!("/api/v1/cast/{id}/control");
    for (command, title) in [
        (json!({ "action": "next" }), "Digital Love"),
        (json!({ "action": "previous" }), "Aerodynamic"),
        (json!({ "action": "jump", "value": 0 }), "One More Time"),
    ] {
        let (status, text) = call_text(&app, Method::POST, &control, &owner, command).await;
        assert_eq!(status, StatusCode::NO_CONTENT, "{text}");
        assert!(
            last_set(&speaker)
                .1
                .contains(&format!("<dc:title>{title}</dc:title>")),
            "{title}"
        );
    }
    let heard = cast_state(&mut phone, |d| d["index"] == 0).await;
    assert_eq!(heard["item_id"], tracks[0]);
    let (status, _) = call_text(
        &app,
        Method::POST,
        &control,
        &owner,
        json!({ "action": "jump", "value": 3 }),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // Stopped from the speaker's own app mid-track: the cast ends.
    speaker.lock().unwrap().position = 50.0;
    cast_state(&mut phone, |d| d["state"]["position"] == 50.0).await;
    speaker.lock().unwrap().transport = "STOPPED".into();
    let stopped = cast_state(&mut phone, |d| d["state"]["stopped"] == true).await;
    assert_eq!(stopped["index"], 0);
    let (status, _) = call_text(
        &app,
        Method::POST,
        &control,
        &owner,
        json!({ "action": "next" }),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn a_sonos_group_is_listed_once_and_plays_on_its_coordinator() {
    let (state, _dir) = common::state().await;
    let mut state = state;
    state.dlna = Arc::new(Dlna::new(true));
    let app = build_router(state.clone(), None);
    let owner = common::setup_owner(&app).await;
    let (tracks, movie) = music(&state).await;
    let zones = r#"<ZoneGroupState><ZoneGroups>
<ZoneGroup Coordinator="RINCON_B01400" ID="RINCON_B01400:7">
<ZoneGroupMember UUID="RINCON_A01400" ZoneName="Living room"/>
<ZoneGroupMember UUID="RINCON_B01400" ZoneName="Kitchen"/>
</ZoneGroup></ZoneGroups></ZoneGroupState>"#;
    let (a_at, living) = fake_renderer(
        sonos_description("RINCON_A01400", "Living room"),
        SONOS_SINK,
        Some(zones.into()),
    )
    .await;
    let (b_at, kitchen) = fake_renderer(
        sonos_description("RINCON_B01400", "Kitchen"),
        SONOS_SINK,
        Some(zones.into()),
    )
    .await;
    state.dlna.add_location(&a_at).await.unwrap().unwrap();
    let coordinator = state.dlna.add_location(&b_at).await.unwrap().unwrap();

    let listed = common::json(
        common::call(
            &app,
            Method::GET,
            "/api/v1/cast/receivers",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    let listed = listed.as_array().unwrap();
    assert_eq!(listed.len(), 1, "{listed:?}");
    assert_eq!(listed[0]["name"], "Sonos · Kitchen + Living room");
    assert_eq!(listed[0]["kind"], "speaker");
    assert_eq!(listed[0]["id"], coordinator);

    let (status, text) = call_text(
        &app,
        Method::POST,
        &format!("/api/v1/cast/{coordinator}/play"),
        &owner,
        json!({ "item_id": tracks[1] }),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{text}");
    assert_eq!(count(&kitchen, "SetAVTransportURI"), 1);
    assert_eq!(count(&living, "SetAVTransportURI"), 0);
    assert!(
        last_set(&kitchen)
            .1
            .contains("<dc:title>Aerodynamic</dc:title>")
    );

    // A Sonos plays music only.
    let (status, _) = call_text(
        &app,
        Method::POST,
        &format!("/api/v1/cast/{coordinator}/play"),
        &owner,
        json!({ "item_id": movie }),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}
