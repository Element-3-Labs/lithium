//! The tray icon (the menu bar on macOS) and its mini player: a small window showing the `tray`
//! page. The page is a view only: the main window sends it what plays (`tray-state`) and runs
//! its commands (`tray-command`), so it opens no server connection of its own.

use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::window::{Effect, EffectState, EffectsBuilder};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, Rect, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

const LABEL: &str = "tray";
const WIDTH: f64 = 420.0;
const HEIGHT: f64 = 540.0;
/// A click on the icon this soon after the player hid on losing focus is that same click: the
/// player stays hidden instead of opening again.
const REOPEN_GRACE: Duration = Duration::from_millis(300);

static HIDDEN_AT: Mutex<Option<Instant>> = Mutex::new(None);
/// The tray player is on (the default): its icon shows, and closing the window keeps Lithium running.
static ENABLED: AtomicBool = AtomicBool::new(true);
/// Present when the person turned the tray player off (read at start, before any page loads).
const OFF_MARKER: &str = "tray-off";

fn marker(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join(OFF_MARKER))
}

/// Whether the tray player is on.
pub fn enabled() -> bool {
    ENABLED.load(Ordering::Relaxed)
}

/// The tray icon and its menu, and the mini player's window (hidden until asked for).
pub fn install(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Lithium", true, None::<&str>)?;
    let check = MenuItem::with_id(app, "check", "Check for Updates…", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Lithium", true, None::<&str>)?;
    // Linux's trays don't pass clicks on the icon to apps: the player is in the menu there.
    let player = MenuItem::with_id(app, "player", "Show player", true, None::<&str>)?;
    let menu = if cfg!(target_os = "linux") {
        Menu::with_items(app, &[&player, &open, &check, &quit])?
    } else {
        Menu::with_items(app, &[&open, &check, &quit])?
    };
    TrayIconBuilder::with_id("main")
        .icon(tauri::include_image!("icons/tray.png"))
        .icon_as_template(true)
        .tooltip("Lithium")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => open_main(app),
            // The page checks, and shows the answer.
            "check" => {
                open_main(app);
                let _ = app.emit("check-updates", ());
            }
            "quit" => app.exit(0),
            "player" => show(app, None),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                rect,
                ..
            } = event
            {
                toggle(tray.app_handle(), rect);
            }
        })
        .build(app)?;
    if marker(app).is_some_and(|path| path.exists()) {
        ENABLED.store(false, Ordering::Relaxed);
        if let Some(icon) = app.tray_by_id("main") {
            icon.set_visible(false)?;
        }
    }
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("tray".into()))
        .title("Lithium")
        .inner_size(WIDTH, HEIGHT)
        .decorations(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        // The page draws its own rounded panel (see `pages/tray.tsx`); the corners show through.
        .transparent(true)
        // What's behind the panel shows blurred (macOS, Windows 11; Linux has no such effect),
        // rounded like the panel. Active: it doesn't fade while the window has no focus.
        .effects(
            EffectsBuilder::new()
                .effects([Effect::Popover, Effect::Acrylic])
                .state(EffectState::Active)
                .radius(16.0)
                .build(),
        )
        .visible_on_all_workspaces(true)
        .build()?;
    Ok(())
}

fn window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(LABEL)
}

fn toggle(app: &AppHandle, icon: Rect) {
    let Some(player) = window(app) else { return };
    let just_hidden = HIDDEN_AT
        .lock()
        .ok()
        .and_then(|at| *at)
        .is_some_and(|at| at.elapsed() < REOPEN_GRACE);
    if player.is_visible().unwrap_or(false) || just_hidden {
        hide(app);
    } else {
        show(app, Some(icon));
    }
}

/// Shows the player next to the tray icon (under it, or above it when the icon is low on the
/// screen, as on Windows' taskbar); without the icon's place, at the screen's top right.
fn show(app: &AppHandle, icon: Option<Rect>) {
    let Some(player) = window(app) else { return };
    let scale = player.scale_factor().unwrap_or(1.0);
    let (width, height) = (WIDTH * scale, HEIGHT * scale);
    let place = match icon {
        Some(icon) => {
            let at: PhysicalPosition<f64> = icon.position.to_physical(scale);
            let size = icon.size.to_physical::<f64>(scale);
            let monitor = app.monitor_from_point(at.x, at.y).ok().flatten();
            let (left, top, right, bottom) =
                monitor.map_or((f64::MIN, f64::MIN, f64::MAX, f64::MAX), |m| {
                    let (p, s) = (m.position(), m.size());
                    (
                        p.x as f64,
                        p.y as f64,
                        (p.x + s.width as i32) as f64,
                        (p.y + s.height as i32) as f64,
                    )
                });
            let gap = 6.0 * scale;
            let x = (at.x + size.width / 2.0 - width / 2.0).clamp(left + gap, right - width - gap);
            let low = at.y > (top + bottom) / 2.0;
            let y = if low {
                at.y - height - gap
            } else {
                at.y + size.height + gap
            };
            PhysicalPosition::new(x, y)
        }
        None => {
            let monitor = player.primary_monitor().ok().flatten();
            let right = monitor.map_or(1280.0, |m| (m.position().x + m.size().width as i32) as f64);
            PhysicalPosition::new(right - width - 12.0 * scale, 40.0 * scale)
        }
    };
    let _ = player.set_position(place);
    let _ = player.show();
    let _ = player.set_focus();
}

/// Hides the player.
pub fn hide(app: &AppHandle) {
    if let Some(player) = window(app) {
        let _ = player.hide();
    }
}

/// The player lost the focus (a click elsewhere, another app): it goes away.
pub fn blurred(app: &AppHandle) {
    if let Ok(mut at) = HIDDEN_AT.lock() {
        *at = Some(Instant::now());
    }
    hide(app);
}

/// The main window, shown and in front.
pub fn open_main(app: &AppHandle) {
    hide(app);
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.unminimize();
        let _ = main.show();
        let _ = main.set_focus();
    }
}

/// Whether the tray player is on (Settings).
#[tauri::command]
pub fn tray_enabled() -> bool {
    enabled()
}

/// Turns the tray player on or off (Settings), and remembers it.
#[tauri::command]
pub fn tray_enable(app: AppHandle, on: bool) -> Result<(), String> {
    let path = marker(&app).ok_or("no data folder")?;
    if on {
        match std::fs::remove_file(&path) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
                return Err(error.to_string());
            }
            _ => {}
        }
    } else {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        std::fs::write(&path, b"").map_err(|e| e.to_string())?;
        hide(&app);
    }
    ENABLED.store(on, Ordering::Relaxed);
    if let Some(icon) = app.tray_by_id("main") {
        icon.set_visible(on).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// From the player: the main window.
#[tauri::command]
pub fn tray_open_main(app: AppHandle) {
    open_main(&app)
}

/// From the player: it hides (Escape).
#[tauri::command]
pub fn tray_hide(app: AppHandle) {
    hide(&app)
}

/// From the player: Lithium quits (its server stops, see `main`).
#[tauri::command]
pub fn tray_quit(app: AppHandle) {
    app.exit(0)
}
