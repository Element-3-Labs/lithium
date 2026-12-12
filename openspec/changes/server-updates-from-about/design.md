# Design

## Context

- The server knows its version (`VERSION`) and already reads the release feed once a day for the "Update available" notice (`notify/sources.rs` `update`, `newer`), but keeps no answer an API can read.
- The Lithium Server app (`apps/server-app/src-tauri`) owns updating: `updater.rs` checks `server-app.json`, downloads, and installs with `server.stop()` → install → `app.restart()`, which starts the server again; on failure it starts the server again and emits `update-failed`.
- The app and its server talk only over loopback HTTP: the app calls `GET /api/v1/manager/state` and `POST /api/v1/manager/shutdown` with the manager secret (`api/manager.rs`, `is_manager`). The server never calls the app.
- How a server was launched: `config.launched_by` (`server-app`, `desktop`, or none) and `config.manager_secret` (set only by the server app).
- Clients see a restart through `GET /api/v1/health` (`version`, and `boot`, new for every process).

## Goals / Non-Goals

**Goals:**
- One admin API for the update status and the request, the same for the web UI and Apple TV.
- The request reaches the server app without a new channel into it.

**Non-Goals:**
- Pushing update status over the events socket (About polls while it's open).
- Remote control of the server app's settings.

## Decisions

1. **Status endpoint: `GET /api/v1/server/update` (`?check=true` reads the feed again), admin only.**
   Answer: `{ version, latest, newer, how: "server-app" | "desktop" | "manual", state: "idle" | "requested" | "installing" | "failed", error }`.
   The latest release comes from the same feed and the same `newer` comparison as the notification, moved into a small shared function with a 10-minute cache in the app state. `how` comes from `launched_by` plus the manager secret (the server app is the only launcher that sets both).
   Alternative: the client asks GitHub itself, as About does for apps. Rejected: the server is the one that knows how it updates, and Apple TV would duplicate the logic.

2. **Request endpoint: `POST /api/v1/server/update`, admin only.**
   It refuses (409) when `how` isn't `server-app` (the message says how it updates) or when nothing is newer, and sets the in-memory state to `requested`. A second request while `requested` or `installing` answers the current state.

3. **The server app polls for it.**
   `GET /api/v1/manager/state` gains `update_requested`. The app checks it every 15 s, in a loop beside the hourly check. When it's set, the app:
   1. reports `installing` (`POST /api/v1/manager/update {"state":"installing"}`);
   2. checks its feed now, then installs the way "Install and restart" does, without waiting for idle.

   On failure, the app has already started the server again, so it reports `{"state":"failed","error":…}` to the new process.
   Alternative: the server calls the app. Rejected: the app has no listener and adding one opens a second local surface; a 15 s poll on loopback costs nothing.

4. **A request nobody takes expires.**
   A server app from before this change never reads `update_requested`. After 2 minutes in `requested`, the state turns `failed`: "The Lithium Server app on that computer didn't take the request: update it there once". From then on it can.

5. **Clients follow the restart through health.**
   After `installing`, About polls `GET /api/v1/health` every 2 s. While the server doesn't answer, the line says "Restarting…". It's done when `boot` changes and the version is the new one. It gives up after 5 minutes with "The server hasn't come back yet".

## Risks / Trade-offs

- [An update interrupts what plays] → The admin chose it. The button's line says what plays now when the state says something does (from `/manager/state`'s busy counts, also in the status answer).
- [A server app before this change] → Decision 4's message. The first update of such an app still happens on its own (automatic, when idle) or by hand on that Mac.
- [The feed and the app's own feed differ] → Both are the latest release's (`latest.json`, `server-app.json`), written by the same release job: same version.
- [State is in memory] → A restart clears it. That is right after a successful install. After a failed one, the app reports `failed` to the new process.

## Migration Plan

No data changes. Older clients ignore the new endpoints. Older server apps fall back as in Decision 4.
