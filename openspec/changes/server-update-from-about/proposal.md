## Why
A server was updated by hand (or by the Lithium Server app, on its own schedule). Admins want to see from About whether their server is out of date and update it in one click.

## What Changes
- About, for each server the person administers: "Check for server updates" and, where the server can install the release itself, "Update server", then the version it came back on.
- Server: `GET /server/update` (the running and newest version, and how this server updates: `self`, `server-app`, `desktop`, `docker`, `manual`) and `POST /server/update` (admins).
- A server from Lithium's archive downloads its platform's archive, checks its signature against Lithium's update key, swaps its files (the old ones kept in `.update-old`) and starts again in place. The Lithium Server app is asked through `manager/state` (`update_requested`) and installs at once. The desktop app's server and Docker say how they update.
- Releases sign every server archive (`.sig`, the apps' update key). The Docker image says it is one (`LITHIUM_INSTALL=docker`).
- The desktop-updates e2e now walks a newer version found when the app opens.

## Impact
- `crates/lithium-server`: `api/server_update.rs`, `api/manager.rs`, `main.rs`; `tar` and `minisign-verify` added.
- `apps/server-app`: polls `update_requested`. `.github/workflows/lithium-release.yml`, `docker/Dockerfile`, `docs/RELEASING.md`.
- Web About (every web-UI shell). Apple TV has no About page with servers' updates: no change there.
- Only from the release after this one: earlier archives aren't signed.
