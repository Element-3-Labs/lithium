## 1. Server

- [x] 1.1 `manager::is_manager` public; `BackupManager` extractor in `api/backups.rs` replacing `CurrentUser` in the backup handlers; `may_restore` accepts the manager.
- [ ] 1.2 Tests: with a loopback peer and the secret, list, back up, inspect and apply work; the secret from another address gets 401; a plain user still gets 403.

## 2. Server app

- [x] 2.1 `backups_api` (only `/server/backups…` and `/server/restore/…`, the secret added, Problem errors as `{status, message}`), `choose_backup`, `open_folder`, `open_ui` with a path.
- [x] 2.2 The Backups tab: status, Back up now, Change backup settings, the list with Verify, Restore… and Delete, Open the folder, Restore from a file….
- [x] 2.3 The restore flow: password, summary, missing folders, Restore and restart, waiting for the server to return.
- [x] 2.4 The new app icon, with the word SERVER (`scripts/server-app-icons.sh`); choosing the backup folder in the tab.

## 3. Checks

- [ ] 3.1 Pre-commit checks; a hand test in the app: back up, verify, delete, restore one of the list and a file.
