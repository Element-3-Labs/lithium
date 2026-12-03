//! The Lithium desktop app: the client's web build in a window, and the server on this computer.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs::File;
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager, RunEvent, State};

mod download;
mod nearby;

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

/// Starts the server on this computer (or returns the one already running): its local address.
#[tauri::command]
async fn start_server(app: AppHandle, server: State<'_, Server>) -> Result<String, String> {
    let port = {
        let mut running = server.0.lock().map_err(|_| "server state unavailable")?;
        if let Some((child, port)) = running.as_mut()
            && child.try_wait().map_err(|e| e.to_string())?.is_none()
        {
            return Ok(format!("http://127.0.0.1:{port}"));
        }
        let paths = app.path();
        let data = paths
            .app_data_dir()
            .map_err(|e| e.to_string())?
            .join("server");
        let logs = paths.app_log_dir().map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&data).map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&logs).map_err(|e| e.to_string())?;
        let log = File::create(logs.join("server.log")).map_err(|e| e.to_string())?;
        let port = pick_port()?;
        let mut command = Command::new(sidecar()?);
        command
            .arg("--data-dir")
            .arg(&data)
            .arg("--port")
            .arg(port.to_string())
            .arg("--log-format")
            .arg("json")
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
        let child = command
            .spawn()
            .map_err(|e| format!("cannot start the server: {e}"))?;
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
        // Temporary: shows what the mouse's side buttons send. Key events have no button.
        if e.r#type() == NSEventType::KeyDown {
            eprintln!(
                "[mouse-history] key code={} flags={:?}",
                e.keyCode(),
                e.modifierFlags()
            );
            return event.as_ptr();
        }
        eprintln!(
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
            eprintln!(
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
    // SAFETY: called on the main thread during setup.
    let monitor = unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(
            NSEventMask::OtherMouseUp
                | NSEventMask::OtherMouseDown
                | NSEventMask::Swipe
                | NSEventMask::KeyDown,
            &handler,
        )
    };
    eprintln!("[mouse-history] monitor installed: {}", monitor.is_some());
    // The monitor lasts as long as the app.
    std::mem::forget(monitor);
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .manage(Server::default())
        .setup(|app| {
            // Notifications go out as Lithium, including in a dev run: the notification plugin
            // sends a dev run's as Terminal, which macOS 26 drops without a word. The first
            // identity set is kept, so this one wins (once a Lithium.app is known to macOS).
            #[cfg(target_os = "macos")]
            if let Err(e) = notify_rust::set_application(&app.config().identifier) {
                eprintln!(
                    "notifications: cannot send as {}: {e}",
                    app.config().identifier
                );
            }
            #[cfg(target_os = "macos")]
            show_banners_in_front();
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
        .invoke_handler(tauri::generate_handler![
            start_server,
            nearby_state,
            nearby_set_offer,
            nearby_answer,
            download::open_download
        ])
        .build(tauri::generate_context!())
        .expect("cannot start Lithium")
        .run(|app, event| {
            if let RunEvent::Exit = event
                && let Ok(mut running) = app.state::<Server>().0.lock()
                && let Some((mut child, _)) = running.take()
            {
                let _ = child.kill();
                let _ = child.wait();
            }
        });
}

/// macOS shows no banner for the app in front unless its notification delegate says so, and the
/// notification library's delegate (`NotificationCenterDelegate`, Objective-C) doesn't: the
/// notification went straight to Notification Center. The web UI already decides when to notify
/// (its "when not in front" or "always" setting), so every notification it sends is shown.
#[cfg(target_os = "macos")]
fn show_banners_in_front() {
    use objc2::ffi::class_addMethod;
    use objc2::runtime::{AnyClass, AnyObject, Bool, Imp, Sel};
    use objc2::sel;

    extern "C-unwind" fn present(
        _this: &AnyObject,
        _cmd: Sel,
        _center: &AnyObject,
        _notification: &AnyObject,
    ) -> Bool {
        Bool::YES
    }
    let Some(class) = AnyClass::get(c"NotificationCenterDelegate") else {
        eprintln!(
            "notifications: no delegate class; banners show only when Lithium isn't in front"
        );
        return;
    };
    // SAFETY: the method matches `userNotificationCenter:shouldPresentNotification:`
    // (BOOL, self, _cmd, two objects), and the class exists for the app's lifetime.
    let added = unsafe {
        let imp: Imp = std::mem::transmute(present as extern "C-unwind" fn(_, _, _, _) -> _);
        class_addMethod(
            class as *const AnyClass as *mut AnyClass,
            sel!(userNotificationCenter:shouldPresentNotification:),
            imp,
            c"c@:@@".as_ptr(),
        )
    };
    if !added.as_bool() {
        eprintln!("notifications: the delegate already decides banners in front");
    }
}
