# Proposal

## Why
Running a server that the whole household uses means using the headless archive. You configure it by hand, it doesn't start at login unless you write a systemd unit or a launchd job, and you update it by hand ("unpack the new archive over the old one"). The desktop app's built-in server is for one person and stops when the app quits.

A small GUI app turns this into an install, a click and nothing else. It implements PRD §4.1 ("Standalone server … Linux, macOS, Windows"), G10 (run a server on this computer) and W9 (system: health, logs, updates).

## What Changes
- **New app, "Lithium Server"** (`apps/server-app`, Tauri 2), for macOS, Windows and Linux. It lives in the menu bar or tray and runs `lithium-server` as its child.
  - **Status:** running, starting, stopped or crashed; version; the addresses other devices use; Start/Stop/Restart; Open Lithium (the web UI in the browser). On first run it offers "Set up your server".
  - **Settings:**
    - data folder (default: the standalone server's own default);
    - share with devices on the network;
    - start at login;
    - install updates automatically.
    - Advanced: port, hardware acceleration, max transcodes.
  - **Logs:** the server log, live, with a level filter, Copy, and Open logs folder.
  - **Crash watch:** an unexpected exit restarts the server, three times with backoff, then it reports the crash.
  - **Updates:** the app updates itself, including the server it bundles. By default it downloads in the background and installs when nobody is streaming. With automatic updates off, it asks first.
- **Server:** loopback-only manager endpoints, which exist only when the server was started by the app with a per-launch secret.
  - activity counts for the idle check;
  - a graceful shutdown that works on every OS.

  The data folder's source reads "Set in the Lithium Server app".
- **Desktop app:** the welcome screen offers "Lithium Server on this computer" when that app's server runs on the same computer.
- **Release:** installers for the Server app (dmg, msi, deb, AppImage) and its own update feed, `server-app.json`. Install docs recommend the app before the archive.

## Capabilities

### New Capabilities
- `server-app`: the standalone Lithium Server app. It covers the server lifecycle, settings, start at login, logs, crash restart, and automatic updates when idle.

### Modified Capabilities
- `server-runtime`: adds the manager control (loopback, secret, activity and shutdown), and the data-folder source "Server app".
- `desktop-app`: the welcome screen offers the Server app's server running on this computer.

## Impact
- **New:** `apps/server-app/` (Tauri app), and a second Vite entry in `apps/web` (`server-app.html`, `src/server-app/`).
- **Server:**
  - `crates/lithium-server/src/api/manager.rs`;
  - `config.rs` (`DataDirSource`);
  - `lib.rs` (shutdown trigger);
  - a new `tests/it/manager` module.
- **Web:**
  - `pages/connect.tsx`;
  - `packages/core/src/serverAbout.ts`.
- **Release:**
  - `.github/workflows/lithium-release.yml`;
  - `scripts/desktop-sidecar.sh` (target folder);
  - a new `scripts/updater-json.mjs`;
  - `apps/site/src/content/docs/install.md`.
- **Dependencies:** the Tauri plugins `autostart`, `single-instance` and `dialog`. They are official and new to this repo.

## Non-goals
- System service mode (launchd, systemd or a Windows service that runs before login).
- Moving the data folder together with its contents.
- Backup and restore.
- A QR code for phones.
- A Windows firewall prompt.
- An internet reachability check.
- A Docker image.
- Windows code signing, which the desktop app doesn't have yet either.
- Replacing the desktop app's built-in server.
