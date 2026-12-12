# Proposal

## Why

Admins can't tell from their apps whether a server runs an old Lithium, and updating a server run by the Lithium Server app means walking to that Mac (its tray, its window) or waiting for it to update when idle. The About page already lists each server's version: it should say when a newer one is out and, where the server can update itself, let an admin start it from any app, a TV included (PRD W9: updates; FR notices to admins about updates).

## What Changes

- The server tells admins, on request, the newest Lithium release and whether it can update itself from here: only a server run by the Lithium Server app can.
- An admin can ask such a server to update now: the server passes the request to the Lithium Server app, which downloads and installs the update and starts the server again on the new version.
- About lists, for each signed-in server: its version, "Lithium <version> is available" when a newer one is out, and, for admins of a server that can update itself, **Update server** with its progress (asking, installing, back on <version>), or how that server updates otherwise (Docker image, archive, the desktop app it runs in).
- "Check for updates" on About also checks every server again.
- Apple TV's About gets the same per-server lines and Update server button (it has no Check for updates of its own: the App Store updates it).

## Capabilities

### New Capabilities
- `server-updates`: the server's update status for admins (its version, the newest release, how it updates), and an admin's request to update a server run by the Lithium Server app, carried out by that app.

### Modified Capabilities
- `about-page`: About shows each server's update status and, for admins, starts a server's update.

## Non-goals

- Updating servers run any other way (Docker, an archive, inside the desktop app): About only says how they update.
- Choosing a version, or going back to an older one.
- Updating the server app's settings remotely (automatic updates stay a setting of that Mac).
- Linux and Windows server app specifics beyond what the Lithium Server app already does on them.

## Impact

- Server: new admin endpoints `GET/POST /api/v1/server/update` (OpenAPI, `x-admin`); the manager state the Lithium Server app polls carries a pending update request; the latest release is read from the release feed (cached).
- Lithium Server app (`apps/server-app/src-tauri`): polls for a requested update and installs it (download, stop, install, restart), reporting failures back.
- Web UI: About page (`pages/about.tsx`), API client regenerated.
- Apple TV: About page.
- Tests: server integration tests (`tests/it/`), web unit tests, e2e script `apps/web/tests/e2e/about-server-update.mjs`.
