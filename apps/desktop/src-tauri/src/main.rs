//! The Lithium desktop app: the client's web build in a window, and the server on this computer.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs::File;
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager, RunEvent, State};

mod discord;
mod download;
mod links;
mod media;
mod nearby;
mod notify;
mod offline;
mod secret;
mod tray;
mod updater;
mod voice;

/// How long the server gets to start listening.
const START_TIMEOUT: Duration = Duration::from_secs(20);
const DEFAULT_PORT: u16 = 8730;

/// The server process this app started, and its port.
#[derive(Default)]
struct Server(Mutex<Option<(Child, u16)>>);

/// The bundled server (next to the app's executable), or `LITHIUM_SERVER_BIN` while developing.
fn sidecar() -> Result<PathBuf, String> {
    if let Ok(path) = std::env::var("LITHIUM_SERVER_BIN") {
        return Ok(path.into());
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let name = if cfg!(windows) {
        "lithium-server.exe"
    } else {
        "lithium-server"
    };
    let path = exe.parent().ok_or("no app folder")?.join(name);
    if path.exists() {
        Ok(path)
    } else {
        Err(format!(
            "the server isn't bundled with this app ({})",
            path.display()
        ))
    }
}

/// 8730 when free (so devices at home find the usual port), else any free port.
fn pick_port() -> Result<u16, String> {
    if TcpListener::bind(("0.0.0.0", DEFAULT_PORT)).is_ok() {
        return Ok(DEFAULT_PORT);
    }
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| e.to_string())?;
    Ok(listener.local_addr().map_err(|e| e.to_string())?.port())
}

fn listening(port: u16) -> bool {
    TcpStream::connect_timeout(
        &SocketAddr::from(([127, 0, 0, 1], port)),
        Duration::from_millis(200),
    )
    .is_ok()
}

/// Starts the bundled server on `port`. Its log is `server.log` in the app's log folder; `append`
/// keeps the previous run's lines (a restart the server asked for).
fn spawn_server(app: &AppHandle, port: u16, shared: bool, append: bool) -> Result<Child, String> {
    let paths = app.path();
    let data = paths
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("server");
    let logs = paths.app_log_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&data).map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&logs).map_err(|e| e.to_string())?;
    let log = File::options()
        .create(true)
        .write(true)
        .append(append)
        .truncate(!append)
        .open(logs.join("server.log"))
        .map_err(|e| e.to_string())?;
    let mut command = Command::new(sidecar()?);
    command
        .env("LITHIUM_LAUNCHED_BY", "desktop")
        .arg("--data-dir")
        .arg(&data)
        .arg("--port")
        .arg(port.to_string())
        .arg("--log-format")
        .arg("json")
        .args(if shared {
            &[][..]
        } else {
            &["--host", "127.0.0.1", "--discovery", "false"][..]
        })
        .stdout(log.try_clone().map_err(|e| e.to_string())?)
        .stderr(log);
    if let Some(ui) = paths
        .resource_dir()
        .ok()
        .map(|r| r.join("web"))
        .filter(|p| p.is_dir())
    {
        command.arg("--ui-dir").arg(ui);
    }
    command
        .spawn()
        .map_err(|e| format!("cannot start the server: {e}"))
}

/// The exit code the server uses to ask to be started again (a restore finishes at start).
const RESTART_CODE: i32 = 75;

/// Starts the server again, on the same port, when it exits asking for it.
fn watch_restarts(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(1)).await;
            let server = app.state::<Server>();
            let Ok(mut running) = server.0.lock() else {
                continue;
            };
            let Some((child, port)) = running.as_mut() else {
                continue;
            };
            if child.try_wait().ok().flatten().and_then(|s| s.code()) != Some(RESTART_CODE) {
                continue;
            }
            let port = *port;
            let shared = app
                .path()
                .app_data_dir()
                .ok()
                .and_then(|d| std::fs::read_to_string(d.join("server-shared")).ok())
                .is_none_or(|s| s.trim() != "false");
            match spawn_server(&app, port, shared, true) {
                Ok(child) => *running = Some((child, port)),
                Err(e) => {
                    eprintln!("the server asked to restart but couldn't: {e}");
                    *running = None;
                }
            }
        }
    });
}

/// Starts the server on this computer (or returns the one already running): its local address.
/// `shared`: reachable and announced on the home network, or for this computer only; remembered,
/// and a change restarts the server. Missing keeps the last choice (shared for older installs).
#[tauri::command]
async fn start_server(
    app: AppHandle,
    server: State<'_, Server>,
    shared: Option<bool>,
) -> Result<String, String> {
    let paths = app.path();
    let choice = paths
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("server-shared");
    let was = std::fs::read_to_string(&choice).map_or(true, |s| s.trim() != "false");
    let shared = shared.unwrap_or(was);
    if let Some(dir) = choice.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(&choice, if shared { "true" } else { "false" }).map_err(|e| e.to_string())?;
    let port = {
        let mut running = server.0.lock().map_err(|_| "server state unavailable")?;
        if let Some((child, port)) = running.as_mut()
            && child.try_wait().map_err(|e| e.to_string())?.is_none()
        {
            if shared == was {
                return Ok(format!("http://127.0.0.1:{port}"));
            }
            // Opened to the network, or closed to it: started again on the same port.
            let _ = child.kill();
            let _ = child.wait();
        }
        let port = pick_port()?;
        let child = spawn_server(&app, port, shared, false)?;
        *running = Some((child, port));
        port
    };
    let deadline = Instant::now() + START_TIMEOUT;
    while !listening(port) {
        let exited = server
            .0
            .lock()
            .ok()
            .and_then(|mut r| r.as_mut().and_then(|(c, _)| c.try_wait().ok().flatten()));
        if exited.is_some() || Instant::now() > deadline {
            return Err(
                "the server didn't start; its log is server.log in the app's log folder".into(),
            );
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    Ok(format!("http://127.0.0.1:{port}"))
}

/// Apps and servers found on the network, and this app's name there.
#[tauri::command]
fn nearby_state(nearby: State<'_, nearby::Nearby>) -> nearby::Snapshot {
    nearby.state()
}

/// The server names this app offers to nearby devices (never tokens).
#[tauri::command]
fn nearby_set_offer(nearby: State<'_, nearby::Nearby>, servers: Vec<String>) {
    let device = nearby.state().device;
    nearby.set_offer(nearby::Offer { device, servers });
}

/// Accepts a nearby device's request with the servers to send it, or declines it (`null`).
#[tauri::command]
fn nearby_answer(
    nearby: State<'_, nearby::Nearby>,
    id: u64,
    bundle: Option<serde_json::Value>,
) -> bool {
    nearby.answer(id, bundle)
}

/// Diagnostics while developing (what the mouse's side buttons send); nothing in release builds.
#[cfg(target_os = "macos")]
macro_rules! debug_trace {
    ($($arg:tt)*) => {
        if cfg!(debug_assertions) {
            eprintln!($($arg)*);
        }
    };
}

/// Sends the mouse's back and forward buttons (AppKit's buttons 3 and 4) to the page's history:
/// macOS's web view doesn't dispatch them to it.
#[cfg(target_os = "macos")]
fn follow_mouse_history(app: &AppHandle) {
    use objc2_app_kit::{NSEvent, NSEventMask, NSEventType};
    use std::ptr::NonNull;

    let app = app.clone();
    let handler = block2::RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
        // SAFETY: AppKit passes the monitor a live event for the length of the call.
        let e = unsafe { event.as_ref() };
        // Debug builds only (see the mask below): what a mouse's side buttons send as keys.
        if e.r#type() == NSEventType::KeyDown {
            debug_trace!(
                "[mouse-history] key code={} flags={:?}",
                e.keyCode(),
                e.modifierFlags()
            );
            return event.as_ptr();
        }
        debug_trace!(
            "[mouse-history] type={:?} button={} dx={}",
            e.r#type(),
            e.buttonNumber(),
            e.deltaX()
        );
        if e.r#type() == NSEventType::OtherMouseDown {
            return event.as_ptr();
        }
        // Logi Options+ sends its back/forward as a swipe; a bare mouse sends buttons 3 and 4.
        let script = if e.r#type() == NSEventType::Swipe {
            match e.deltaX() {
                dx if dx > 0.0 => "history.back()",
                dx if dx < 0.0 => "history.forward()",
                _ => return event.as_ptr(),
            }
        } else {
            match e.buttonNumber() {
                3 => "history.back()",
                4 => "history.forward()",
                _ => return event.as_ptr(),
            }
        };
        for window in app.webview_windows().values() {
            debug_trace!(
                "[mouse-history] {} focused={:?}",
                window.label(),
                window.is_focused()
            );
            if window.is_focused().unwrap_or(false) {
                let _ = window.eval(script);
            }
        }
        event.as_ptr()
    });
    // Keys are watched in debug builds only, to see what a mouse sends; never in a release.
    let mut mask = NSEventMask::OtherMouseUp | NSEventMask::OtherMouseDown | NSEventMask::Swipe;
    if cfg!(debug_assertions) {
        mask |= NSEventMask::KeyDown;
    }
    // SAFETY: called on the main thread during setup.
    let monitor = unsafe { NSEvent::addLocalMonitorForEventsMatchingMask_handler(mask, &handler) };
    debug_trace!("[mouse-history] monitor installed: {}", monitor.is_some());
    // The monitor lasts as long as the app.
    std::mem::forget(monitor);
}

fn main() {
    // WebKitGTK's DMA-BUF renderer draws the first frame and then never repaints on many Linux
    // setups (NVIDIA, some Wayland compositors, the AppImage's bundled libraries): the window
    // looks alive but clicks seem to do nothing. Off unless the person set it themselves.
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        // SAFETY: first thing in main, before any other thread exists.
        unsafe { std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1") };
    }
    // A second launch (a link opened while the app runs) hands its link to this one (Windows, Linux).
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            tray::open_main(app)
        }))
        .plugin(tauri_plugin_deep_link::init());
    // macOS notifications are the app's own (see `notify`).
    #[cfg(not(target_os = "macos"))]
    let builder = builder.plugin(tauri_plugin_notification::init());
    // The voice key, from any app: pressed and released, to the web UI (see `voice_shortcut`).
    let builder = builder.plugin(
        tauri_plugin_global_shortcut::Builder::new()
            .with_handler(|app, _shortcut, event| {
                let pressed = event.state() == tauri_plugin_global_shortcut::ShortcutState::Pressed;
                let _ = app.emit_to("main", "voice-key", pressed);
            })
            .build(),
    );
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    builder
        .manage(Server::default())
        .setup(|app| {
            app.manage(offline::Offline::new(
                app.path().app_data_dir()?.join("offline"),
            ));
            media::install(app.handle());
            links::install(app.handle());
            tray::install(app.handle())?;
            watch_restarts(app.handle().clone());
            #[cfg(target_os = "macos")]
            follow_mouse_history(app.handle());
            let handle = app.handle().clone();
            let device = hostname::get()
                .ok()
                .and_then(|name| name.into_string().ok())
                .map(|name| name.trim_end_matches(".local").to_owned())
                .unwrap_or_else(|| "Lithium desktop".into());
            // Nearby devices are a convenience: without them, link codes still work.
            match nearby::Nearby::start(&device, move |event| {
                let _ = match event {
                    nearby::Event::Request(incoming) => handle.emit("nearby-request", incoming),
                    nearby::Event::Expired(id) => handle.emit("nearby-expired", id),
                };
            }) {
                Ok(service) => {
                    app.manage(service);
                }
                Err(error) => eprintln!("nearby devices unavailable: {error}"),
            }
            Ok(())
        })
        .on_window_event(|window, event| match event {
            // With the tray player on (the default), closing the window leaves Lithium running in
            // the tray: music plays on, and the server keeps serving the household. Quit ends it.
            // Off, there's no way back but opening the app again: closing quits.
            tauri::WindowEvent::CloseRequested { api, .. } if window.label() == "main" => {
                api.prevent_close();
                if tray::enabled() {
                    let _ = window.hide();
                    let _ = window.emit("window-hidden", ());
                } else {
                    window.app_handle().exit(0);
                }
            }
            tauri::WindowEvent::Focused(false) if window.label() == "tray" => {
                tray::blurred(window.app_handle());
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            start_server,
            secret::local_secret_get,
            secret::local_secret_set,
            nearby_state,
            nearby_set_offer,
            nearby_answer,
            download::open_download,
            notify::notify,
            notify::notification_permission,
            voice::voice_start,
            voice::voice_stop,
            voice::voice_cancel,
            voice::voice_permission,
            voice::voice_shortcut,
            voice::voice_pill,
            media::media_update,
            media::media_capture,
            discord::discord_available,
            discord::discord_update,
            discord::discord_clear,
            offline::offline_put,
            offline::offline_cancel,
            offline::offline_bytes,
            offline::offline_remove,
            offline::offline_usage,
            offline::offline_base,
            updater::check_update,
            updater::install_update,
            tray::tray_open_main,
            tray::tray_enabled,
            tray::tray_enable,
            tray::tray_hide,
            tray::tray_quit,
            links::launch_link
        ])
        .build(tauri::generate_context!())
        .expect("cannot start Lithium")
        .run(|app, event| {
            // The Dock icon, clicked while the window is closed (macOS).
            #[cfg(target_os = "macos")]
            if let RunEvent::Reopen { .. } = event {
                tray::open_main(app);
            }
            if let RunEvent::Exit = event {
                discord::clear_on_exit();
            }
            if let RunEvent::Exit = event
                && let Ok(mut running) = app.state::<Server>().0.lock()
                && let Some((mut child, _)) = running.take()
            {
                let _ = child.kill();
                let _ = child.wait();
            }
        });
}
