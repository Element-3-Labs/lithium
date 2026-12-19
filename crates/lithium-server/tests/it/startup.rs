use std::net::{IpAddr, Ipv4Addr};

use lithium_server::config::{Config, LogFormat};

fn config(data_dir: &std::path::Path, port: u16) -> Config {
    // A server started by a test never sends the usage count.
    // SAFETY: called before the server starts, while no other thread reads the environment.
    unsafe { std::env::set_var("LITHIUM_USAGE", "off") };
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

/// Runs `lithium-server name [args…] --data-dir <dir>`: (exit code, stdout, stderr).
fn name_command(dir: &std::path::Path, args: &[&str]) -> (i32, String, String) {
    let out = std::process::Command::new(env!("CARGO_BIN_EXE_lithium-server"))
        .arg("name")
        .args(args)
        .arg("--data-dir")
        .arg(dir)
        // A port nothing listens on, so no note about a running server.
        .env("LITHIUM_PORT", "9")
        .output()
        .unwrap();
    let text = |b: Vec<u8>| String::from_utf8(b).unwrap().trim().to_owned();
    (
        out.status.code().unwrap(),
        text(out.stdout),
        text(out.stderr),
    )
}

#[test]
fn the_name_command_names_a_new_folder_and_refuses_an_empty_name() {
    let dir = tempfile::tempdir().unwrap();
    let data = dir.path().join("new");
    assert_eq!(name_command(&data, &["  Living room "]).1, "Living room");
    assert_eq!(
        name_command(&data, &[]),
        (0, "Living room".into(), String::new())
    );

    let (code, out, err) = name_command(&data, &["   "]);
    assert_eq!((code, out.as_str()), (2, ""));
    assert!(err.contains("1 to 100 characters"), "{err}");
    assert_eq!(name_command(&data, &[]).1, "Living room");
}

#[tokio::test]
async fn the_name_command_renames_a_server_in_use() {
    let (state, dir) = crate::common::state().await;
    let app = lithium_server::api::router(state.clone()).with_state(state);
    assert_eq!(name_command(dir.path(), &["Attic"]).0, 0);
    let health = crate::common::json(crate::common::get(&app, "/api/v1/health").await).await;
    assert_eq!(health["server_name"], "Attic");
}
