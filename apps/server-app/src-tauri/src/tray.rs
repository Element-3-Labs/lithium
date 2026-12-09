//! The menu bar (macOS) or tray icon: the server's state and its actions. The menu is rebuilt on
//! every change, so it only holds what applies now.

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager};

use crate::server::{Phase, Server};
use crate::updater::Updates;

const ID: &str = "main";

pub fn install(app: &AppHandle) -> tauri::Result<()> {
    TrayIconBuilder::with_id(ID)
        .icon(tauri::include_image!("icons/tray.png"))
        .icon_as_template(true)
        .tooltip("Lithium Server")
        .menu(&menu(app)?)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| crate::menu_action(app, event.id().as_ref()))
        .build(app)?;
    Ok(())
}

/// Shows the current state and actions.
pub fn refresh(app: &AppHandle) {
    let Some(tray) = app.tray_by_id(ID) else {
        return;
    };
    if let Ok(menu) = menu(app) {
        let _ = tray.set_menu(Some(menu));
    }
}

fn menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let snapshot = app.state::<Server>().snapshot();
    let status = match snapshot.phase {
        Phase::Running => "Lithium is running",
        Phase::Starting => "Lithium is starting…",
        Phase::Stopping => "Lithium is stopping…",
        Phase::Restarting => "Lithium is restarting…",
        Phase::Stopped => "Lithium is stopped",
        Phase::Crashed => "Lithium stopped unexpectedly",
    };
    let running = snapshot.phase == Phase::Running;
    let menu = Menu::new(app)?;
    menu.append(&MenuItem::with_id(
        app,
        "status",
        status,
        false,
        None::<&str>,
    )?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    let open = if snapshot.needs_setup {
        "Set up your server"
    } else {
        "Open Lithium"
    };
    menu.append(&MenuItem::with_id(
        app,
        "open",
        open,
        running,
        None::<&str>,
    )?)?;
    match snapshot.phase {
        Phase::Running | Phase::Starting => {
            menu.append(&MenuItem::with_id(app, "stop", "Stop", true, None::<&str>)?)?;
            menu.append(&MenuItem::with_id(
                app,
                "restart",
                "Restart",
                running,
                None::<&str>,
            )?)?;
        }
        Phase::Stopping | Phase::Restarting => {
            menu.append(&MenuItem::with_id(
                app,
                "stop",
                "Stop",
                false,
                None::<&str>,
            )?)?;
        }
        Phase::Stopped | Phase::Crashed => {
            menu.append(&MenuItem::with_id(
                app,
                "start",
                "Start",
                true,
                None::<&str>,
            )?)?;
        }
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    match app.state::<Updates>().ready() {
        Some(version) => menu.append(&MenuItem::with_id(
            app,
            "update",
            format!("Install Lithium {version} and restart"),
            true,
            None::<&str>,
        )?)?,
        None => menu.append(&MenuItem::with_id(
            app,
            "check",
            "Check for Updates…",
            true,
            None::<&str>,
        )?)?,
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(
        app,
        "window",
        "Open Server App",
        true,
        None::<&str>,
    )?)?;
    menu.append(&MenuItem::with_id(
        app,
        "settings",
        "Settings…",
        true,
        None::<&str>,
    )?)?;
    menu.append(&MenuItem::with_id(
        app,
        "quit",
        "Quit Lithium Server",
        true,
        None::<&str>,
    )?)?;
    Ok(menu)
}
