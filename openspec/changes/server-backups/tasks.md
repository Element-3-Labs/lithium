# Tasks

## 1. Backup archive

- [ ] 1.1 Add the `zip` crate (deflate, aes-crypto) and create `src/backup/mod.rs`, with:
  - `snapshot()`: `VACUUM INTO`, then delete the watch-history rows when that part is off;
  - `archive()`: the zip with `manifest.json`, the keys, `lithium.toml` and the chosen folders, AES when a password is given.

  Verify with unit tests:
  - the snapshot passes `integrity_check` while a writer runs;
  - watch history is absent when off;
  - an encrypted archive refuses the wrong password;
  - the manifest hashes match.
- [ ] 1.2 Add `verify()`: hashes, `integrity_check`, and the schema version compared with the compiled migrations. Verify with unit tests for OK, a damaged file and a newer schema.
- [ ] 1.3 Add the `Destination` trait and the folder destination (local and `smb://` through `Shares`), with a temp name then rename. Verify with unit tests: put, list, fetch and delete on a temp folder, and that a failed put leaves no final name.

## 2. Settings, schedule and runs

- [ ] 2.1 Settings:
  - JSON under `backup`, with defaults (data folder `backups`, daily 03:00, keep 7, subtitles, torrents and watch history on);
  - sealed `backup_password` and `backup_dest_secret`;
  - load and save helpers.

  Verify with a unit test of the defaults and of secrets never appearing in the public view.
- [ ] 2.2 `run(state, reason)`:
  - a job in `state.jobs` (cancellable);
  - a free-space check;
  - build in `backups-tmp`;
  - `put`, then retention (this server's files only);
  - `backup_last`;
  - a `problem` notification on failure;
  - one run at a time.

  Verify with an integration test in a new `tests/it/backups.rs` module: back up now, then the file appears at the destination and the job finishes "done".
- [ ] 2.3 Add the schedule tick in `lib.rs`, the pure `due()` with unit tests (daily, weekly, a run missed while off, no double run), and the "no success for 3× the interval" notification, once a day. Verify with `cargo nextest run -E 'test(/backup/)'`.

## 3. Restore

- [ ] 3.1 `restore::inspect`: unpack into `restore/staged`, verify, refuse a newer schema, and return the manifest, library folders and their existence, and the old data folder. Verify with unit tests: wrong password, newer schema, missing folder reported.
- [ ] 3.2 `restore::apply(remaps)`: rewrite path prefixes in every path column, `organize_runs.entries` and the two settings. Rewrite the old data folder in `subtitles.path`. Then write `restore/ready`. Verify with a unit test that seeds each column and checks every one is rewritten, and nothing outside the prefix.
- [ ] 3.3 Restart request: `AppState.restart`, `main.rs` exits 75 after a graceful shutdown, and the "start the server again to finish" log. Verify with an integration test that apply ends the server with code 75.
- [ ] 3.4 `restore::finish` at start, before `db::open`: move the current files into `before-restore-<date>`, move the staged ones in, undo on error, and discard an incomplete stage. Verify with unit tests for the full swap and a forced failure halfway that rolls back.
- [ ] 3.5 The Lithium Server app (`apps/server-app/src-tauri/src/server.rs`) and the desktop sidecar watch restart at once on exit 75, without counting a crash; the app shows "Restarting". Verify with a server-app unit test of the exit-code decision, and `cargo test` in `apps/server-app/src-tauri`.
- [ ] 3.6 Integration test (`tests/it/backups.rs`): back up a seeded server, then restore it into an empty data folder on another port with a remapped library folder. Check:
  - the same server id;
  - an old session token still works;
  - the library path is remapped;
  - watch state, a playlist and a sealed share password survive.

## 4. API and settings page

- [ ] 4.1 `src/api/backups.rs`:
  - settings get and put;
  - test destination;
  - list;
  - back up now;
  - verify;
  - download link (reusing the media-download token and `attachment()`);
  - delete;
  - restore inspect and apply.

  Admin only. The restore routes are also open while there is no owner. Add them to the OpenAPI document and regenerate `packages/api-client`. Verify with integration tests for the auth (member → 403, no owner → restore allowed, owner exists → anonymous 401) and a download.
- [ ] 4.2 `PUT /server/restore/upload`: a streaming body to file, with a free-space check against `Content-Length`. Verify with an integration test that uploads a 20 MB file and inspects it.
- [ ] 4.3 Web page `pages/server/[key]/settings/backups.tsx`:
  - the nav entry in `SETTING_GROUPS` and the quick finder;
  - cards for Status, What, Where, When, Password and Backups;
  - `data-arrival` on "Back up now";
  - Download, Verify, Restore and Delete with a confirm.

  Verify with `pnpm typecheck`, a vitest for any pure helper (next-run text, sizes), and an e2e script in `apps/web/tests/e2e/` (Chrome).
- [ ] 4.4 The restore dialog, shared by settings and setup:
  - choose → password → summary → remap missing folders (`FolderPicker shares`) → confirm with the identity warning;
  - then "Restarting…", polling health, and a reload.

  Verify with an e2e restore on a scratch server.
- [ ] 4.5 `pages/setup.tsx`: "Restore from a backup" (upload or a server path), using the same dialog. Verify with an e2e on a fresh scratch server that it ends signed in as the restored owner.

## 5. More destinations

- [ ] 5.1 S3-compatible (`rusty-s3`, multipart above 100 MB). Verify against a local MinIO: put, list, fetch, delete and test.
- [ ] 5.2 WebDAV (`reqwest`: PUT to `.partial`, MOVE, PROPFIND, DELETE). Verify against a local WebDAV container, or a minimal test server in the test.
- [ ] 5.3 SFTP (`russh`, `russh-sftp`; password or key; the host key pinned on Test). Verify against a local SSH container, or by hand, and record which.
- [ ] 5.4 Destination fields in the Where card for each kind, with `SecretField` and Test. Verify with the e2e from 4.3 extended to switch kinds.

## 6. Backup before upgrades and docs

- [ ] 6.1 In `db::open`: when migrations are pending on an existing database, copy it and both keys to `backups/before-<version>-<date>/`, keep 3, and abort the start on error. Verify with unit tests: pending → copy made; none pending → no copy; a write error → the start fails and the database is unchanged.
- [ ] 6.2 Rewrite the install.md "Backups" section: what is saved, the settings page, restoring and moving to a new machine, `RestartForceExitStatus=75` for systemd, and the backup before upgrades. Verify with the site docs test (`pnpm --filter site test`).

## 7. Integration checks

- [ ] 7.1 By hand on a scratch server run by the Lithium Server app: back up now, download, verify, restore from settings, and watch it restart and come back.
- [ ] 7.2 Run `/impeccable audit` on the Backups page and the restore dialog, and fix the findings.
- [ ] 7.3 Run the full pre-commit checks (`cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo nextest run`, then `pnpm typecheck && pnpm test`). Then stop every test server and delete the scratch data.
