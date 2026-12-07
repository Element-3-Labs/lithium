# Design

## Context
This builds on existing server pieces:

- **Data folder.** It holds `lithium.db` (SQLite in WAL mode, a pool of 10, writes with `BEGIN IMMEDIATE`), `identity.key`, `secrets.key`, `lithium.toml`, `images/`, `thumbnails/`, `subtitles/`, `torrents/`, plus the `downloads/` folder and the caches.
- **Sealed secrets.** `Secrets::seal`/`open` (`src/share/secrets.rs`) uses `secrets.key`. It seals:
  - share passwords;
  - the SMTP password;
  - connection secrets;
  - AI keys.

  Restoring the database without that key loses all of them.
- **SMB and local disk** go through one API, `Shares` (`src/share/mod.rs`): `copy_in` writes to a temporary name then renames, plus `list`, `remove` and `reader`.
- **Jobs.** The job registry is `state.jobs` (`src/jobs.rs`). Periodic work uses hand-written `tokio::time::interval` loops started in `lib.rs`. Each run is remembered with a mark in the `settings` table (`notify/sources.rs`).
- **Downloads** use a two-step link (`api/media_downloads.rs`): a token and `attachment()`.
- **Uploads** today read the whole body into memory.
- **Restarts.** The server cannot restart itself or swap its database at runtime. It stops through `AppState.shutdown`. The Lithium Server app restarts it only after a crash.
- **Paths** are absolute in:
  - `library_folders.path`, `media_files.path`;
  - `items.local_poster`/`local_backdrop`/`local_nfo`/`match_saved_to`;
  - `scan_dirs.path`/`sidecars`, `written_files.path`, `imported_files.path`;
  - `organize_runs.entries` (JSON);
  - `subtitles.path` (inside the data folder);
  - the `downloads_dir` and `torrent_watch_folder` settings.

## Goals / Non-Goals

**Goals:**
- One file restores a whole server.
- A backup never blocks the server.
- A failed backup or restore never leaves a half state.

**Non-Goals:**
- Swapping the database while the server keeps running.
- Our own encryption format.
- Streaming the archive straight to the destination without a local temporary file.

## Decisions

### Snapshot with `VACUUM INTO`
`VACUUM INTO '<tmp>/lithium.db'` on one pool connection gives a consistent, compact copy while readers and writers continue. It is a single statement, with no C backup API binding. Optional rows (watch history) are then deleted in the copy, never in the live database.

*Rejected: copying the files.* WAL makes a plain copy inconsistent.

### Archive with the `zip` crate (deflate, aes-crypto)
It reads and writes. It supports WinZip AES-256, which 7-Zip and most tools open, so you can open your own backup without Lithium. It is sync, so it runs in `spawn_blocking`.

*Rejected:*
- tar + zstd + our own ChaCha20 envelope: no standard tool opens it.
- extending `src/zip.rs`: it only writes stored entries.

The password is sealed in the settings table (`backup_password`), the same as `smtp_password`.

### Build locally, then upload
The zip is built in `<data>/backups-tmp/`, its SHA-256 is computed, and then it is handed to the destination's `put`.
- Every destination writes to a temporary name, then renames:
  - folders and SMB do this already (`copy_in`);
  - S3 has an atomic put;
  - WebDAV uses `PUT` to `.partial`, then `MOVE`;
  - SFTP writes then renames.
- One code path, one failure model.
- The cost is local disk equal to the backup size. Free space is checked first, with a clear error.

### Destination trait
`src/backup/dest.rs`:
```rust
trait Destination {
    put(local_file, name);
    list() -> [(name, size, time)];
    fetch(name) -> temp file;
    delete(name);
    test();
}
```
Implementations:
- **Folder** (local or `smb://`): `Shares`.
- **S3:** `rusty-s3` signing over the existing `reqwest`. A multipart upload above 100 MB.
- **WebDAV:** `reqwest` with `PUT`/`PROPFIND`/`MOVE`/`DELETE`.
- **SFTP:** `russh` + `russh-sftp`, pure Rust, so no OpenSSL or libssh on Windows. The host key is pinned on first Test and shown in the UI.

### Settings shape
One JSON value under the `backup` key: destination kind and non-secret fields, schedule, keep, parts. The secrets are separate sealed keys: `backup_password` and `backup_dest_secret`. The API never returns secrets, only `has_password` and `has_secret`. The UI uses the `SecretField` pattern.

### Schedule
- A 10-minute tick loop started in `lib.rs`. The pure function `due(last_success_or_attempt, schedule, now_local) -> bool` is unit-tested.
- `backup_last` (time and result) is stored in the settings table. A run that is still going blocks a second one (`AtomicBool`).
- **Retention:** list the destination, read each `lithium-backup-*` manifest's server id, and delete the oldest past N. Manifests are cached by name in memory, so they are not fetched each time.
  - Shortcut: for S3, WebDAV and SFTP, the server id is read from the file name (it includes the server's short id), not the manifest.

### Restore: stage, exit 75, swap at start
The pool is shared by every task, so swapping the database live is unsafe. Instead:
1. **Inspect** unpacks into `<data>/restore/staged/`, verifies the hashes and runs `integrity_check`. It reads the staged database's schema version from `_sqlx_migrations` and compares it with the migrations compiled into this server.
2. **Apply:**
   - opens the staged database alone and rewrites the remapped prefixes in each path column;
   - in `organize_runs.entries`, it rewrites the JSON strings by prefix;
   - writes `restore/ready`;
   - sets `AppState.restart = true` and notifies `shutdown`.

   `main.rs` exits with 75 when the flag is set.
3. **At start**, in `lib.rs` before `db::open`, `restore::finish(data_dir)` swaps the files. Each move is a rename on the same disk, recorded in a list so it can be undone in reverse on error.

**Exit code 75** (`EX_TEMPFAIL`):
- The server app and the desktop sidecar watch restart on it without counting a crash.
- With systemd, add `RestartForceExitStatus=75`.

**On a new server**, the setup screen's restore uses the same endpoints. They are allowed while `users` has no owner, the same guard as the setup endpoints.

### Streaming upload
`PUT /server/restore/upload` takes `axum::body::Body` and writes it chunk by chunk into `<data>/restore/upload.zip`. Its body limit is lifted, and free space is checked against `Content-Length` first.

### Backup before upgrades
In `db::open`:
- After connecting, compare the applied migrations with the compiled `MIGRATOR`.
- If some are pending and at least one was applied, run `VACUUM INTO backups/before-<version>-<date>/lithium.db` and copy both keys beside it.
- Prune to 3, then migrate.
- An error aborts the start, as the spec requires.

## Risks / Trade-offs
- **The backup holds every secret** → optional AES password, warnings on the page, and the default destination is inside the data folder, which already holds those keys.
- **Two servers with one identity after a migration** (the old one left running) → a warning in the confirm step. It cannot be enforced.
- **Local temp space for large backups** (artwork, thumbnails) → checked before starting, with a clear error. Both are off by default.
- **New dependencies** (`zip`, `rusty-s3`, `russh`, `russh-sftp`) → all pure Rust. SFTP adds the most build time.
- **A stale `restore/ready` from a crash** between staging and exit → `finish` validates the staged manifest before swapping and discards an incomplete stage.
- **Exit code 75 with no supervisor** → a clear log line. The docs cover systemd.

## Migration Plan
- No schema migration: the settings go in the existing `settings` table.
- The first start with this version creates the default schedule. The first backup runs at the next 03:00.
- **Rollback:** an older server ignores the `backup*` settings keys and the `backups/` folder.
