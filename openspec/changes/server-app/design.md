# Design

## Context
See proposal.md (Why).

**What already exists**
- **Desktop bundling.** The desktop app bundles `lithium-server`, ffmpeg, ffprobe and `web/` through `scripts/desktop-sidecar.sh`, and spawns the server with `std::process::Command` (`apps/desktop/src-tauri/src/main.rs`). It stops the server with `child.kill()`: SIGKILL on Unix and TerminateProcess on Windows, so the graceful shutdown in `lib.rs` (`shutdown_signal`) never runs.
- **Server options.** The server takes everything as flags or `LITHIUM_*` variables (`config.rs`). `default_data_dir()` is the standalone default.
- **Desktop updates.** The desktop app updates through `tauri-plugin-updater`, reading `latest.json` from the latest GitHub release, which `tauri-action` writes. The release workflow builds the desktop app for 4 targets.
- **Activity counts.** The live activity counts already exist: `state.transcoder.active()` and the code behind `GET /stats/activity`. Downloads come from the torrent engine.

## Goals / Non-Goals
**Goals:**
- One more Tauri app, sharing the web UI's components and tokens.
- A graceful stop on every OS.
- Updates with no interaction that never cut a stream.

**Non-Goals:**
- Sharing the Rust process code with the desktop app. The two lifecycles differ: restarts, crash watch and graceful stop.
- Changing how the desktop app runs its own server. Its SIGKILL is a separate fix.

## Decisions
1. **The server is a child of the tray app, not an OS service.** It needs no admin rights, works the same on all three OSes, and Tauri has autostart. The cost: it runs only while someone is logged in. A service mode is a later, Advanced option.

2. **Graceful stop over HTTP, not signals.** Windows has no SIGTERM for console-less children.
   - `POST /api/v1/manager/shutdown` notifies a `tokio::sync::Notify` that `shutdown_signal()` also awaits.
   - The app falls back to kill after 15 s.
   - Alternative rejected: `CTRL_BREAK_EVENT` on Windows. It needs a process group and a console, and is fragile.

3. **Manager endpoints are gated three ways.**
   - They are mounted only when `LITHIUM_MANAGER_SECRET` is set.
   - They require a loopback peer (`ConnectInfo`).
   - They require a bearer that equals the secret, compared in constant time.

   Anything else gets 404, so the endpoints don't reveal they exist. The secret is 32 random bytes, a new one for each launch, passed in the environment (not argv, which `ps` shows), and never logged.
   - Alternative rejected: an admin API token. The app would have to hold a long-lived admin credential.

4. **Settings live in the app (`settings.json`) and are passed as flags.** The flags override `lithium.toml`, so whatever a person put in that file still works for keys the app doesn't set. The app passes only:
   - `--data-dir --port --host --discovery`, always;
   - the Advanced values, only when they differ from the default.

   Share off maps to `--host 127.0.0.1 --discovery false`, as in the desktop app.

5. **The UI is a second Vite entry in `apps/web`** (`server-app.html`, built with `--mode server-app` into `dist-server-app/`). It reuses shadcn/ui, Tabs, Switch, AdvancedToggle and the tokens, and gets a consistent look for free. It imports nothing from the media app's routes.

6. **Its own update feed.** `tauri-action` writes `latest.json` and would overwrite the desktop's. So the Server app builds with `pnpm tauri build`, and `scripts/updater-json.mjs` writes `server-app.json` from the bundles' `.sig` files. The format is the same Tauri v2 static JSON. It uses the same minisign key, so no new secret is needed.

7. **The idle rule is a pure function** of `{streams, transcodes}`: idle when both are 0. Downloads don't block: librqbit resumes them after the restart.
   - Polled every minute once an update is downloaded.
   - If the state endpoint is unreachable, the server is down, so installing is fine.

8. **Crash backoff.** Waits of 2 s, 10 s, then 60 s. The count resets after 10 minutes of uptime. The tray and window get a `server-state` event.

9. **Desktop probe.** The welcome screen fetches `http://127.0.0.1:8730/api/v1/health` with a 1 s timeout. If the answer's `server_id` differs from the desktop's own local server, it offers the entry. The web view's CSP already allows loopback HTTP, because the desktop app talks to its own server on 127.0.0.1.

10. **No orphan servers.** ⌘Q on macOS can end the app without the exit request the app handles. So the app also stops the server on its final exit event. On Unix, a server started with a manager secret checks its parent process every 2 s and shuts down gracefully once the app is gone (crash or kill). Windows would need a job object (`shortcut:` in the code).

## Risks / Trade-offs
- **Port clash with the desktop's built-in server** (both want 8730). The desktop already falls back to a random port when 8730 is taken. The Server app reports "Port in use" and suggests one. Whichever starts first wins, and both keep working.
- **Two data folders on one computer** (desktop's and the Server app's). This is intended and documented: they are different servers.
- **Windows unsigned.** SmartScreen warns on install, the same as the desktop today. Updates still verify the minisign signature.
- **Linux tray.** Needs libayatana-appindicator. The AppImage bundles it; the .deb declares the dependency, as the desktop does.
- **Autostart on macOS** uses a LaunchAgent (the plugin's default), which works unsigned in dev.
- **The updater replaces the app while the server is stopped.** If the install fails, the app relaunches the old version, and the server starts again from the same data.

## Migration Plan
- Nothing to migrate. The default data folder is the headless server's, so someone moving from the archive keeps their library.
- **Rollback:** uninstall the app. The data folder stays, and the archive can run on it.
