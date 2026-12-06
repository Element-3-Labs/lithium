# Tasks

## 1. Desktop
- [x] 1.1 `tray.rs`: the tray icon (template icon on macOS), its menu (Open Lithium, Quit Lithium, plus Show player on Linux), and the `tray` window (no decorations, always on top, hidden from the taskbar), shown under the icon on click and hidden when it loses focus. Commands `tray_open_main`, `tray_hide` and `tray_quit`. Verify: `cargo clippy` and a manual check in the desktop app.
- [x] 1.2 `main.rs`: closing the main window hides it and emits `window-hidden`; the Dock icon shows it again (macOS). Verify manually: music keeps playing after the window closes, and Quit stops the server.

## 2. Web
- [x] 2.1 `lib/desktopTray.ts`: from `nowPlaying` and `otherApps`, the plain state sent to the `tray` window (`tray-state`, with the songs after the playing one and their lengths), again on `tray-hello`; `tray-command` moves and jumps in the queue, searches the server's music (`tray-found`) and adds what was found (now, next, at the end), and otherwise runs through `playerControl` (here) or `command` (another app); the first `window-hidden` sends the "still in the tray" notification. Verify: vitest of the state built from a now-playing and an app list, and of the music found.
- [x] 2.2 `pages/tray.tsx`: the mini player (artwork, title, controls, timeline, volume; the songs coming next under it with their lengths, choosing one jumps to it, drag or Alt+↑/↓ moves it; an "Add" button opening a search whose results go in the queue now, next or at the end; a "Your other apps" button at the bottom opening their list; Open Lithium and Quit), Escape hides it; it opens with the focus on the panel, where Space plays or pauses. Verify: `pnpm typecheck`, and a manual check in the desktop app with the keyboard alone.

## 3. Setting
- [x] 3.1 `tray.rs`: `tray_enabled` / `tray_enable` (an empty `tray-off` file in the app's data folder; read at start); off hides the icon and makes closing the main window quit (`main.rs`). `lib/desktopTray.ts`: `trayPlayer`, `loadTrayPlayer`, `setTrayPlayer`; `TrayPlayerSwitch`. Verify: `cargo clippy`, `pnpm typecheck`, and a manual check.
- [x] 3.2 The switch on the desktop settings page (Settings → Playback, "Tray player"), with the settings rework.
