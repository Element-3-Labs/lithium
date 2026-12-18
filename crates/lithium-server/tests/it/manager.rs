//! The Lithium Server app's control: loopback, secret, activity and graceful shutdown.

use std::net::{IpAddr, Ipv4Addr};
use std::time::Duration;

use lithium_server::config::{Config, LogFormat, Secret};
use reqwest::StatusCode;

const SECRET: &str = "launch-secret";

fn config(data_dir: &std::path::Path, port: u16, secret: Option<&str>) -> Config {
    Config {
        data_dir: data_dir.to_path_buf(),
        data_dir_source: lithium_server::config::DataDirSource::ServerApp,
        config_file: None,
        host: IpAddr::V4(Ipv4Addr::LOCALHOST),
        port,
        ui_dir: None,
        log: "info".into(),
        log_format: LogFormat::Pretty,
        ffprobe: "ffprobe".into(),
        discovery: false,
        ffmpeg: "ffmpeg".into(),
        hardware_acceleration: lithium_server::config::HardwareAcceleration::None,
        max_transcodes: 1,
        manager_secret: secret.map(|s| Secret(s.into())),
    }
}

fn free_port() -> u16 {
    std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port()
}

/// Waits until the server on `base` answers.
async fn wait(base: &str) {
    for _ in 0..200 {
        if reqwest::get(format!("{base}/health")).await.is_ok() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("the server didn't start");
}

#[tokio::test]
async fn only_the_app_with_its_secret_gets_in_and_can_stop_the_server() {
    let dir = tempfile::tempdir().unwrap();
    let port = free_port();
    let base = format!("http://127.0.0.1:{port}/api/v1");
    let server = lithium_server::run_until(
        config(dir.path(), port, Some(SECRET)),
        std::future::pending(),
    );
    let app = async {
        wait(&base).await;
        let client = reqwest::Client::new();
        let state = format!("{base}/manager/state");

        let none = client.get(&state).send().await.unwrap();
        assert_eq!(none.status(), StatusCode::NOT_FOUND);
        let wrong = client
            .get(&state)
            .bearer_auth("not-it")
            .send()
            .await
            .unwrap();
        assert_eq!(wrong.status(), StatusCode::NOT_FOUND);
        let denied = client
            .post(format!("{base}/manager/shutdown"))
            .send()
            .await
            .unwrap();
        assert_eq!(denied.status(), StatusCode::NOT_FOUND);

        // The jobs: closed to anyone else, and the app can turn one off.
        let (jobs, switches) = (
            format!("{base}/manager/activity"),
            format!("{base}/manager/jobs"),
        );
        let off = serde_json::json!({"id": "sonic", "enabled": false});
        for url in [&jobs, &switches] {
            let none = client.get(url).bearer_auth("not-it").send().await.unwrap();
            assert_eq!(none.status(), StatusCode::NOT_FOUND, "{url}");
        }
        let none = client.put(&switches).json(&off).send().await.unwrap();
        assert_eq!(none.status(), StatusCode::NOT_FOUND);
        let pause = client.post(format!("{jobs}/matching/pause")).send().await;
        assert_eq!(pause.unwrap().status(), StatusCode::NOT_FOUND);
        let list = client.get(&jobs).bearer_auth(SECRET).send().await.unwrap();
        assert_eq!(list.status(), StatusCode::OK);
        let set = client.put(&switches).bearer_auth(SECRET).json(&off);
        let set: serde_json::Value = set.send().await.unwrap().json().await.unwrap();
        assert_eq!(set[0], off);
        let wrong = serde_json::json!({"id": "matching", "enabled": false});
        let wrong = client.put(&switches).bearer_auth(SECRET).json(&wrong);
        assert_eq!(
            wrong.send().await.unwrap().status(),
            StatusCode::BAD_REQUEST
        );

        let busy: serde_json::Value = client
            .get(&state)
            .bearer_auth(SECRET)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(
            busy,
            serde_json::json!({"streams": 0, "transcodes": 0, "downloads": 0, "update_requested": false})
        );

        let stop = client
            .post(format!("{base}/manager/shutdown"))
            .bearer_auth(SECRET)
            .send()
            .await
            .unwrap();
        assert_eq!(stop.status(), StatusCode::ACCEPTED);
    };
    // The server only returns once the shutdown endpoint stopped it.
    let (result, ()) =
        tokio::time::timeout(Duration::from_secs(60), async { tokio::join!(server, app) })
            .await
            .expect("the server stops");
    assert!(result.is_ok(), "{result:?}");
}

#[tokio::test]
async fn without_a_secret_there_is_no_manager() {
    let dir = tempfile::tempdir().unwrap();
    let port = free_port();
    let base = format!("http://127.0.0.1:{port}/api/v1");
    let (done, finished) = tokio::sync::oneshot::channel::<()>();
    let server = lithium_server::run_until(config(dir.path(), port, None), async {
        let _ = finished.await;
    });
    let app = async {
        wait(&base).await;
        let response = reqwest::Client::new()
            .get(format!("{base}/manager/state"))
            .bearer_auth("")
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
        let _ = done.send(());
    };
    let (result, ()) = tokio::join!(server, app);
    assert!(result.is_ok(), "{result:?}");
}
