## Context

The app runs the server with a per-launch secret (`LITHIUM_MANAGER_SECRET`). `api::manager::allowed` accepts it from a loopback peer only, for `/manager/state` and `/manager/shutdown`. The backup endpoints (`api/backups.rs`) use `CurrentUser` and `require_manager`; the restore endpoints use `may_restore`, which is open while the server has no account. The web UI's backups page and `RestoreDialog` speak the generated API client with a user session, which the app doesn't have.

## Decisions

- **The secret opens the backup routes.** `manager::is_manager(state, extensions, headers)` is the existing check, made public. A `BackupManager` extractor in `api/backups.rs` accepts that, or a `CurrentUser` that passes `require_manager`. It replaces `current: CurrentUser` in the backup handlers, and `may_restore` accepts the manager first. The OpenAPI document is unchanged: the secret isn't a public way in.
- **The app forwards; the web view never sees the secret.** One Tauri command, `backups_api(method, path, body)`, sends the request to `http://127.0.0.1:<port>/api/v1<path>` with the secret. It refuses any path outside `/server/backups` and `/server/restore/`. It returns the JSON, or `{status, message}` built from the Problem body, so the UI can tell 409 ("needs a password") from other errors. This avoids CORS, and avoids giving the secret to web code.
- **Files and folders:** `choose_backup` is the system file picker limited to `.zip`; restore sends its path (`InspectRequest.path` already exists). `open_folder(path)` opens a folder, and only a folder that exists. Missing library folders use the existing `choose_folder`.
- **Restart:** apply answers 202 and the server exits with code 75; the app already restarts it on 75 (server-backups). The tab polls `state` until the server is running again, then reloads its list.
- **UI:** `server-app/Backups.tsx`, using the app's existing pieces (`Button`, `AlertDialog`, the `Row`/card look) and `lib/backups.ts` (`whereText`, `backupDate`) for the same wording as the web page. **Change backup settings** opens `/settings` in the browser through `open_ui(path)`.

## Risks / Trade-offs

- [The secret now opens more than shutdown] → it was already enough to stop the server; it's per launch, in the environment only, and loopback-only. Restore through the secret is only possible on this computer, which already holds the data folder.
- [A large backup verify or restore takes a while] → the buttons show progress; the calls have no timeout.
