use std::net::{IpAddr, Ipv4Addr};

use lithium_server::config::{Config, LogFormat};

fn config(data_dir: &std::path::Path, port: u16) -> Config {
    Config {
        data_dir: data_dir.to_path_buf(),
        data_dir_source: lithium_server::config::DataDirSource::Flag,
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
        manager_secret: None,
    }
}

#[tokio::test]
async fn port_in_use_names_the_address() {
    let taken = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = taken.local_addr().unwrap().port();
    let dir = tempfile::tempdir().unwrap();

    let err = lithium_server::run_until(config(dir.path(), port), std::future::pending())
        .await
        .unwrap_err();
    let message = format!("{err:#}");
    assert!(message.contains(&format!("127.0.0.1:{port}")), "{message}");
}

#[tokio::test]
async fn unwritable_data_dir_names_the_path() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("not-a-dir");
    std::fs::write(&file, "").unwrap();
    let data_dir = file.join("data");

    let err = lithium_server::run_until(config(&data_dir, 0), std::future::pending())
        .await
        .unwrap_err();
    let message = format!("{err:#}");
    assert!(message.contains("not-a-dir"), "{message}");
}

#[tokio::test]
async fn stops_when_shutdown_resolves() {
    let dir = tempfile::tempdir().unwrap();
    let result = lithium_server::run_until(config(dir.path(), 0), async {}).await;
    assert!(result.is_ok(), "{result:?}");
}
