# Proposal

## Why
A server has no backups. Losing a disk loses every account, library match, setting, watch history and stored password. Moving to a new computer means starting over. The only guidance is an outdated note in the install docs about copying files by hand.

This implements the "backups" part of PRD W8 (Settings). The goal is that one backup file restores a whole server, on the same machine or on a new one.

## What Changes
- **Backups**, a zip file that never holds media. It contains:
  - a consistent copy of the database;
  - the server's identity and secrets keys;
  - its config file;
  - the parts you choose:
    - downloaded subtitles (default on);
    - torrent resume state (default on);
    - artwork (default off);
    - preview thumbnails (default off);
    - watch history (default on).
- **Optional password.** With it, the zip is AES-encrypted and 7-Zip can open it.
- **Destinations:**
  - a local folder or an SMB share;
  - S3-compatible storage;
  - WebDAV;
  - SFTP.

  Any backup can also be downloaded through the browser.
- **Schedule:** off, daily or weekly, at a chosen hour. It keeps the last N.
  - **Default:** daily at 03:00 into `<data folder>/backups`, keeping 7.
  - Each run is a job on the Activity page.
- **Verify** checks a backup without restoring it.
- **Restore** replaces the whole server with a backup:
  - **where:** from Settings → Backups, or from the setup screen of a new server;
  - **library folders:** those missing on the new machine are remapped first;
  - **finishing:** the server restarts to finish (exit code 75), and the files it replaced are kept aside;
  - **identity:** it takes the backed-up server's identity, so it is the same server, moved.
- **Backup before upgrades:** a server version that changes the database saves a snapshot first.
- **Admin notifications** when a backup fails, or when none has succeeded for three times the interval.
- **The Lithium Server app and the desktop app** restart their server when it exits with code 75.
- **Docs:** the install guide's Backups section is rewritten.

## Non-goals
- Merging a backup into a server already in use (importing users or libraries next to existing ones).
- Backing up media, downloads or caches.
- Several destinations or schedules at once.
- Incremental or deduplicated backups. Each backup is a full archive.
- Restoring parts of a backup (one user, one library).

## Capabilities

### New Capabilities
- `server-backups`: what a backup holds, its password, destinations, schedule and retention, verify, restore and migration, backup before upgrades, and failure notifications.

### Modified Capabilities
- `server-runtime`:
  - the server exits with code 75 to ask for a restart;
  - it finishes a staged restore at start, rolling back on failure;
  - it saves a snapshot before migrating the database.
- `desktop-app`: the built-in server restarts on exit code 75.
- `server-app` (in the in-flight change of that name): the app restarts the server on exit code 75 without counting a crash.

## Impact
- **Server**:
  - new modules `src/backup/` and `src/api/backups.rs`;
  - start-up changes in `src/lib.rs`, `src/main.rs` and `src/db.rs`;
  - new dependencies: `zip` (deflate, AES), `rusty-s3`, `russh`, `russh-sftp`.
- **API:** new admin endpoints under `/api/v1/server/backups` and `/api/v1/server/restore`. The restore endpoints are also open while the server has no owner. Regenerate `packages/api-client`.
- **Web**:
  - a new settings page `pages/server/[key]/settings/backups.tsx`;
  - a restore flow in `pages/setup.tsx`;
  - a nav entry in `ServerLayout.tsx`.
- **Apps**: `apps/server-app` and `apps/desktop` (restart on exit code 75).
- **Docs**: `apps/site/src/content/docs/install.md`.
- **Security:**
  - a backup holds every stored password and the server key, so the password option and its warnings matter;
  - destination credentials are sealed with the server's secrets key and never sent back to the browser.
