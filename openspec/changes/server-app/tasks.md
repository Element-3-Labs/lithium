# Tasks

## 1. Server: manager control
- [x] 1.1 Add `api/manager.rs`:
  - `GET /api/v1/manager/state` → `{streams, transcodes, downloads}`;
  - `POST /api/v1/manager/shutdown`.

  Mount it only when `LITHIUM_MANAGER_SECRET` is set. Require a loopback peer and a bearer equal to the secret (constant-time compare); anything else gets 404. Shutdown notifies a `Notify` that `shutdown_signal()` also awaits.

  Verify with a new `tests/it/manager` module:
  - no secret → 404;
  - wrong secret → 404;
  - right secret → counts;
  - without the env variable → 404;
  - shutdown → the server future returns.
- [x] 1.2 Add `DataDirSource::Manager` when `--launched-by server-app`, and the About wording "Set in the Lithium Server app" in `packages/core/src/serverAbout.ts`. Verify with unit tests in `config.rs` and `serverAbout`. Regenerate the api-client.

## 2. App scaffold
- [x] 2.1 Create `apps/server-app`:
  - `package.json` with the `tauri` scripts, plus a root script `pnpm dev:server-app`;
  - `src-tauri` with Cargo, `tauri.conf.json` (identifier `computer.lithium.server`, product name "Lithium Server", the updater endpoint `…/releases/latest/download/server-app.json`, the same pubkey) and capabilities limited to the app's commands and dialog;
  - icons copied from the desktop app.

  Make `scripts/desktop-sidecar.sh` take the target `binaries` folder.

  Verify: `pnpm dev:server-app` opens an empty window and a tray icon.
- [x] 2.2 Add a second Vite entry: `apps/web/server-app.html` and `src/server-app/main.tsx`, built with `--mode server-app` into `dist-server-app/`; dev on its own port. Verify: `pnpm --filter web build --mode server-app` outputs `dist-server-app/server-app.html`, and the normal build is unchanged.

## 3. Server lifecycle in the app
- [x] 3.1 `settings.rs`: `settings.json` with the defaults from the spec; `args(&Settings) -> Vec<String>`. Verify with unit tests: defaults, share off adds `--host 127.0.0.1 --discovery false`, and Advanced values are passed only when set.
- [x] 3.2 `server.rs`:
  - spawn with the settings, the per-launch secret in the environment and `--launched-by server-app`;
  - rotate the log (`server.log`, `server.1.log`);
  - health wait;
  - graceful stop through the manager endpoint, falling back to kill after 15 s;
  - crash watch with backoff (2/10/60 s, reset after 10 min);
  - a `server-state` event.

  Verify: a unit test for the backoff schedule; by hand, a killed server restarts, and Stop logs "stopped" and exits 0.
- [x] 3.3 `main.rs`:
  - single-instance (focus the window);
  - tray menu (state, Open Lithium, Start/Stop, Restart, Settings…, Quit);
  - closing the window hides it (accessory app on macOS);
  - Quit stops the server first;
  - start on launch when the setting is on;
  - autostart plugin wired to the setting, started hidden.
  - Commands: `state`, `start`, `stop`, `restart`, `settings_get`, `settings_set`, `choose_folder`, `open_ui`, `open_logs`, `log_tail`.

  Verify by hand: second launch focuses the window, and the login item appears and disappears with the switch.

## 4. The app's UI
- [x] 4.1 Status tab:
  - state and version;
  - Start/Stop/Restart;
  - Open Lithium, or "Set up your server" when there is no owner;
  - addresses with copy buttons;
  - a crashed state with the log's last lines;
  - `data-arrival` on the main action.

  Verify: a vitest for the state → label/action mapping.
- [x] 4.2 Settings tab:
  - data folder (Change…, with the "nothing is moved" note);
  - share; start at login; start the server on open; automatic updates;
  - AdvancedToggle with port, hardware acceleration and max transcodes;
  - "Restart to apply" when needed;
  - port in use with a suggested free one.

  Verify by hand on test port 18820.
- [x] 4.3 Logs tab: last 500 lines, refreshed every 2 s, level filter, Copy, Open logs folder. Verify: a vitest for the level filter on JSON log lines.

## 5. Updates
- [ ] 5.1 `updater.rs`:
  - check at launch and every 6 h;
  - automatic mode downloads, then every minute checks the pure `idle(streams, transcodes)`, stops the server gracefully, installs and relaunches;
  - ask mode emits `update-ready` to the window banner and tray item "Install and restart".
  - Dev override `LITHIUM_UPDATE_FEED`.

  Verify: unit tests for `idle`; by hand, against a fake feed, the update waits while a stream plays.

## 6. Desktop finds it
- [x] 6.1 `pages/connect.tsx` welcome: on desktop, probe `127.0.0.1:8730/api/v1/health` (1 s). If it answers with a `server_id` other than our own local server's, show "Lithium Server on this computer" first, and connect as for a found server. Verify: a vitest for the probe decision; e2e first-launch in Chrome still passes.

## 7. Release and docs
- [x] 7.1 `lithium-release.yml`: a `server-app` matrix with the 4 targets (sidecar, web build `--mode server-app`, `pnpm tauri build`, upload to the draft release). `scripts/updater-json.mjs` builds `server-app.json` from the `.sig` files. Verify: a node self-check of the script against sample `.sig` files; the workflow passes `actionlint`.
- [x] 7.2 Docs:
  - `apps/site/src/content/docs/install.md` recommends the Lithium Server app first and updates the "Updates" section;
  - `docs/RELEASING.md` mentions `server-app.json`;
  - `apps/server-app/README.md`.

  Verify: the site build passes.
- [ ] 7.3 `/impeccable audit` on the app's UI. Run the full pre-commit checks, then stop every test server and dev app.
