# Tasks

## 1. Server: update status and request

- [ ] 1.1 Move the feed read and `newer` from `notify/sources.rs` into a shared function, with a 10-minute cache in the app state, and keep the notification on it. Verify: the existing notification tests pass (`cargo nextest run -E 'test(/^notify::/)'`).
- [ ] 1.2 Add `GET /api/v1/server/update` (`?check=true`), admin only, `x-admin` in OpenAPI: version, latest, newer, how (`server-app` / `desktop` / `manual`), state, error. Verify: a new `tests/it/server_update.rs` module (in `main.rs`) with a stub feed: newer, up to date, an unreadable feed, a non-admin refused, `how` for each launcher.
- [ ] 1.3 Add `POST /api/v1/server/update`: 409 with how it updates when not `server-app`, 409 "This server runs the newest Lithium" when nothing is newer, else `requested`. A request nobody takes turns `failed` after 2 minutes. Verify: integration tests for each case (the expiry with a short test duration).
- [ ] 1.4 Add `update_requested` to `GET /api/v1/manager/state`, and `POST /api/v1/manager/update {state, error}` (manager only) to report `installing` and `failed`. Verify: integration tests through the manager secret; the endpoint 404s without it. Regenerate the API client (`pnpm --filter @lithium/api-client generate`).

## 2. Lithium Server app: carry out the request

- [ ] 2.1 In `apps/server-app/src-tauri/src/updater.rs`, poll the manager state every 15 s. On `update_requested`: report `installing`, check now, then install without waiting for idle. On failure, report `failed` with the reason once the server is back. Verify: a unit test of the decision (requested, already installing, nothing newer), and `cargo clippy` for the app.
- [ ] 2.2 Check it end to end by hand: a debug server app with `LITHIUM_UPDATE_FEED` pointed at a local feed of a newer build. Request through the API, then the server comes back on the new version. Note the steps in `apps/server-app/README.md`.

## 3. Web UI: About

- [ ] 3.1 On About's "Your servers": for servers the person administers, load the update status. Show "Lithium <v> is available", how it updates, or "up to date". Show **Update server** for `server-app`. "Check for updates" checks the servers too (`check=true`). Verify: vitest for the line's wording from a status (each `how` and `state`).
- [ ] 3.2 Update server: request, follow the state, then follow health until the new `boot` and version ("Restarting…", done, "Couldn’t update", "hasn't come back yet"). Announce the result in the status line. D-pad reachable. Verify: vitest of the follow-up's steps with a fake clock.
- [ ] 3.3 e2e `apps/web/tests/e2e/about-server-update.mjs`: an admin sees a `manual` server's update line, a non-admin sees the version only, and Update server on a `server-app` server shows its progress. The server's update API is stubbed in the page, since a real install needs the server app. Run with `node tests/e2e/run.mjs about-server-update`.

## 4. Apple TV: About

- [ ] 4.1 Mirror 3.1 and 3.2 in `apps/appletv/src/app/(app)/about.tsx`, with the shared wording and follow-up logic moved to `packages/core` (used by both). Verify: core vitest, the Apple TV typecheck, and a look in the simulator.

## 5. Specs

- [ ] 5.1 Fix the `about-page` spec's "every platform" for Check for updates: Apple TV has no app check (the App Store updates it). Verify: `openspec validate server-updates-from-about`.
