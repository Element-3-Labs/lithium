# Proposal

## Why

Backups live in the web app, behind an owner or admin sign-in. The person who runs the Lithium Server app is at the server's own computer. They should be able to see whether backups work, make one, and restore one there, without opening the browser or remembering a password.

Implements PRD §4.1 (standalone server), G10 (run a server on this computer) and W9 (system: health and maintenance). Builds on the `server-backups` change.

## What Changes

- **Lithium Server app:** a **Backups** tab.
  - Status: the last backup (when, and whether it worked or why it failed), the next one, where backups go, **Back up now**, and **Change backup settings**, which opens the web page.
  - The list of backups, each with **Verify**, **Restore…** and **Delete** (with a confirmation). **Open the folder** is there when backups go to a folder on this computer, and **Choose another folder** (or **Use the default folder**) changes it.
  - **Restore from a file…**: pick a backup `.zip` on this computer.
  - The restore flow:
    1. ask for the password if the backup has one;
    2. summarise the backup (server, date, version);
    3. ask for a new place for each library folder missing here;
    4. **Restore and restart**. The app shows the server restarting and coming back.
  - The tab needs the server to be running; while it is stopped, the tab says so and offers **Start**.
- **Server:** the backup and restore endpoints also accept the app that manages the server: the per-launch manager secret, from this computer only, as for the manager endpoints today. The checks for everyone else are unchanged.
- **App icon:** the mark over the word SERVER, in place of the server badge. Not a spec change.

## Non-goals

- Editing the other backup settings in the app (what to include, S3, WebDAV or SFTP destinations, schedule, password): **Change backup settings** opens the web page for that. Only the folder on this computer is chosen in the app.
- Restoring while the server can't start. That would need a restore run by the command line before the database opens; it's a possible later change.
- Downloading a backup through the app (the files are on this computer, or at the destination).

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `server-backups`: the endpoints also accept the managing app's secret.
- `server-app`: adds "Backups in the app". This capability is still in the unarchived `server-app` change.

## Impact

- **Server:**
  - `src/api/manager.rs`: the secret check, shared;
  - `src/api/backups.rs`: an extractor that accepts a manager user or the app;
  - tests in `tests/it/backups.rs`.
- **Server app:**
  - `src-tauri/src/main.rs`: a `backups_api` command that forwards only `/server/backups…` and `/server/restore/…` with the secret, plus `choose_backup` and `open_folder`;
  - `apps/web/src/server-app/Backups.tsx`, with the tab added in `App.tsx`;
  - `scripts/server-app-icons.sh` and the icons.
- No new dependency.
