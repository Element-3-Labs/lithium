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
    let tv = Arc::new(Mutex::new(Tv {
        transport: "NO_MEDIA_PRESENT".into(),
        ..Tv::default()
    }));
    let shared = Arc::clone(&tv);
    let soap = move |headers: HeaderMap, body: String| {
        let tv = Arc::clone(&shared);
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
                "GetProtocolInfo" => {
                    "<Source></Source><Sink>http-get:*:video/mp4:*,http-get:*:video/mp2t:*</Sink>"
                        .into()
                }
                _ => String::new(),
            };
            (StatusCode::OK, answer(&action, &fields))
        }
    };
    let app = Router::new()
        .route("/dmr", get(|| async { DESCRIPTION }))
        .route("/av", post(soap.clone()))
        .route("/rc", post(soap.clone()))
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
        "SELECT s.position FROM user_item_state s JOIN users u ON u.id = s.user_id WHERE u.username = ? AND s.item_id = ?",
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
