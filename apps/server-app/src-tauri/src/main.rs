//! Lithium Server: runs a Lithium server on this computer from the menu bar or the tray.
//! It starts the bundled server with its settings, keeps it running, and updates itself.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod server;
mod settings;
mod tray;
mod updater;

use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

use server::{Server, Snapshot};
use settings::Settings;

/// Started by the login item: stays in the tray.
const HIDDEN: &str = "--hidden";
/// The most log lines the window asks for.
const MAX_LINES: usize = 2000;

struct Config {
    path: PathBuf,
    settings: Mutex<Settings>,
}

/// Set once quitting started, so the exit it ends with isn't held back again.
pub static QUITTING: AtomicBool = AtomicBool::new(false);

pub fn settings(app: &AppHandle) -> Settings {
    let config = app.state::<Config>();
    let settings = config.settings.lock().unwrap_or_else(|e| e.into_inner());
    settings.clone()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SettingsView {
    settings: Settings,
    /// The folder the server uses now (the chosen one or the default).
    data_dir: String,
    default_data_dir: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Saved {
    restart_needed: bool,
}

#[tauri::command]
fn state(server: State<'_, Server>) -> Snapshot {
    server.snapshot()
}

#[tauri::command]
async fn start(app: AppHandle) -> Result<(), String> {
    let server = app.state::<Server>();
    server.reset_failures();
    server.start(&app).await
}

#[tauri::command]
async fn stop(app: AppHandle) -> Result<(), String> {
    app.state::<Server>().stop(&app).await
}

#[tauri::command]
async fn restart(app: AppHandle) -> Result<(), String> {
    let server = app.state::<Server>();
    server.stop(&app).await?;
    server.reset_failures();
    server.start(&app).await
}

#[tauri::command]
fn settings_get(app: AppHandle) -> Result<SettingsView, String> {
    let settings = settings(&app);
    let default = settings::default_data_dir(&app.path().data_dir().map_err(|e| e.to_string())?);
    Ok(SettingsView {
        data_dir: server::data_dir(&app, &settings)?.display().to_string(),
        default_data_dir: default.display().to_string(),
        settings,
    })
}

#[tauri::command]
fn settings_set(app: AppHandle, settings: Settings) -> Result<Saved, String> {
    if settings.port == 0 {
        return Err("Choose a port between 1 and 65535.".into());
    }
    if let Some(dir) = &settings.data_dir
        && !dir.is_absolute()
    {
        return Err("Choose a full folder path.".into());
    }
    let config = app.state::<Config>();
    let old = settings_lock(&config).clone();
    settings.save(&config.path)?;
    if settings.start_at_login != old.start_at_login {
        login_item(&app, settings.start_at_login)?;
    }
    let restart_needed = old.restart_needed(&settings);
    *settings_lock(&config) = settings;
    Ok(Saved { restart_needed })
}

fn settings_lock(config: &Config) -> std::sync::MutexGuard<'_, Settings> {
    config.settings.lock().unwrap_or_else(|e| e.into_inner())
}

/// The system folder chooser; None when cancelled.
#[tauri::command]
async fn choose_folder(app: AppHandle) -> Option<String> {
    use tauri_plugin_dialog::DialogExt;
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("Choose the server's data folder")
            .blocking_pick_folder()
    })
    .await
    .ok()??;
    picked.into_path().ok().map(|p| p.display().to_string())
}

/// Opens the web UI in the default browser (its setup wizard when there's no owner yet).
#[tauri::command]
fn open_ui(server: State<'_, Server>) -> Result<(), String> {
    open(&format!("http://localhost:{}", server.snapshot().port))
}

#[tauri::command]
fn open_logs(app: AppHandle) -> Result<(), String> {
    let logs = app.path().app_log_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&logs).map_err(|e| e.to_string())?;
    open(&logs.display().to_string())
}

/// The server log's last lines.
#[tauri::command]
fn log_tail(app: AppHandle, lines: usize) -> Result<String, String> {
    let logs = app.path().app_log_dir().map_err(|e| e.to_string())?;
    Ok(server::tail(&logs.join("server.log"), lines.min(MAX_LINES)))
}

#[tauri::command]
fn update_ready(updates: State<'_, updater::Updates>) -> Option<String> {
    updates.ready()
}

#[tauri::command]
async fn install_update(app: AppHandle) -> Result<(), String> {
    updater::install(&app).await
}

/// Opens a web address in the browser, or a folder in the file manager.
fn open(target: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let mut command = std::process::Command::new("open");
    #[cfg(target_os = "windows")]
    let mut command = {
        // `explorer` opens both folders and web addresses, without a console window.
        std::process::Command::new("explorer")
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut command = std::process::Command::new("xdg-open");
    command
        .arg(target)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Couldn't open {target}: {e}"))
}

fn login_item(app: &AppHandle, on: bool) -> Result<(), String> {
    let launcher = app.autolaunch();
    let result = if on {
        launcher.enable()
    } else {
        launcher.disable()
    };
    result.map_err(|e| format!("Couldn't change the login item: {e}"))
}

pub fn show_window(app: &AppHandle, tab: Option<&str>) {
    #[cfg(target_os = "macos")]
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
    if let Some(tab) = tab {
        let _ = app.emit("show-tab", tab);
    }
}

/// Stops the server gracefully, then exits.
fn quit(app: &AppHandle) {
    if QUITTING.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = app.state::<Server>().stop(&app).await;
        app.exit(0);
    });
}

/// The tray menu's actions.
pub fn menu_action(app: &AppHandle, id: &str) {
    let run = |action: fn(AppHandle) -> tauri::async_runtime::JoinHandle<Result<(), String>>| {
        drop(action(app.clone()));
    };
    match id {
        "open" => {
            let _ = open_ui(app.state::<Server>());
        }
        "start" => run(|app| tauri::async_runtime::spawn(start(app))),
        "stop" => run(|app| tauri::async_runtime::spawn(stop(app))),
        "restart" => run(|app| tauri::async_runtime::spawn(restart(app))),
        "update" => run(|app| tauri::async_runtime::spawn(install_update(app))),
        "settings" => show_window(app, Some("settings")),
        "quit" => quit(app),
        _ => {}
    }
}

fn main() {
    let hidden = std::env::args().any(|a| a == HIDDEN);
    let app = tauri::Builder::default()
        // First: a second launch only shows this one's window.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            show_window(app, None);
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![HIDDEN]),
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Server::default())
        .manage(updater::Updates::default())
        .setup(move |app| {
            let handle = app.handle().clone();
            let path = app.path().app_data_dir()?.join("settings.json");
            let first_run = !path.exists();
            let settings = Settings::load(&path);
            if first_run {
                // Saved now, so the login item's state and the file agree from the start.
                let _ = settings.save(&path);
            }
            // The login item follows the setting (it may have been removed in System Settings).
            if let Err(e) = login_item(&handle, settings.start_at_login) {
                eprintln!("{e}");
            }
            let start = settings.start_server;
            app.manage(Config {
                path,
                settings: Mutex::new(settings),
            });
            tray::install(&handle)?;
            Server::watch(handle.clone());
            if start {
                let app = handle.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = app.state::<Server>().start(&app).await;
                });
            }
            updater::spawn(handle.clone());
            if hidden {
                #[cfg(target_os = "macos")]
                let _ = handle.set_activation_policy(tauri::ActivationPolicy::Accessory);
            } else {
                show_window(&handle, None);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window keeps the app (and the server) in the tray.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
                #[cfg(target_os = "macos")]
                let _ = window
                    .app_handle()
                    .set_activation_policy(tauri::ActivationPolicy::Accessory);
            }
        })
        .invoke_handler(tauri::generate_handler![
            state,
            start,
            stop,
            restart,
            settings_get,
            settings_set,
            choose_folder,
            open_ui,
            open_logs,
            log_tail,
            update_ready,
            install_update,
        ])
        .build(tauri::generate_context!())
        .expect("Lithium Server failed to start");
    app.run(|app, event| match event {
        // Quit from the app menu (⌘Q) or the system: stop the server gracefully first.
        RunEvent::ExitRequested { api, .. } if !QUITTING.load(Ordering::SeqCst) => {
            api.prevent_exit();
            quit(app);
        }
        // Every way out (⌘Q can skip the request above): the server stops gracefully first.
        RunEvent::Exit => {
            let _ = tauri::async_runtime::block_on(app.state::<Server>().stop(app));
        }
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => show_window(app, None),
        _ => {}
    });
}
