# Tasks

## 1. Who can download (server)
- [x] 1.1 Migration `0042_downloads.sql` (`users.downloads`, nullable). Add `downloads` and `can_download` to `User` through `USER_COLUMNS`, `PUT /settings/server` `downloads` (admins), and `PATCH /users/{id}` `downloads` (local and remote accounts). Verify with integration tests:
  - off by default;
  - after the switch is turned on, a local account's `can_download` is true and a friend's false;
  - an admin allows the friend;
  - switching Robin off turns his `can_download` false.

## 2. Download links and files (server)
- [x] 2.1 `src/zip.rs`: a streamed, store-only ZIP64 writer (local headers with data descriptors, CRC-32 while streaming, central directory, ZIP64 end records) and safe entry names. Verify with unit tests:
  - a small archive passes `unzip -t` (when installed) and an in-test parser (names, sizes, CRCs);
  - an entry over 4 GB from a fake reader gets ZIP64 sizes;
  - names lose `..`, separators and reserved characters, and duplicates are numbered.
- [x] 2.2 `POST /items/{id}/download` (permission, visibility, files with archive paths, total size, a 10-minute token) and `GET /download/{token}`: one file served like direct play (local, share, torrent) with an attachment name and ranges; several files as the streamed ZIP. Factor the shared file serving out of `stream::session_file`. Verify with integration tests in a new `tests/it/media_downloads.rs`:
  - `403` while the switch is off;
  - a movie's bytes are equal to the file, with `Content-Disposition` and a working `Range`;
  - an album downloads as a ZIP that the test parser verifies;
  - a kid gets `404` on a movie above their limit, and an album leaves out a track rated above it;
  - an unknown token gets `404`, and an expired one `404`.
- [x] 2.3 Run `pnpm generate:api` and verify `pnpm typecheck`.

## 3. Web
- [x] 3.1 `DownloadButton` on title pages (size; "Download all · N files" for containers), a "Download" item in the track and episode row menus, hidden without `can_download` and in TV mode. Verify with a unit test for the label and size text, and `pnpm typecheck`.
- [ ] 3.2 The "Allow people to download media" switch on the server settings page, and "Can download media" in `UserDialog` (local and friend accounts, the default shown, the server-off note). Verify with `pnpm typecheck` and e2e `apps/web/tests/e2e/downloads.mjs` (Chrome):
  - turning the switch on shows Download to a local user;
  - the movie downloads (Playwright `download` event, with name and size);
  - the album downloads as a ZIP;
  - switching that user off hides Download;
  - a friend sees none.

## 4. Desktop
- [ ] 4.1 An `open_download(url)` Tauri command (http/https only; the system opener) used by `DownloadButton` in the desktop app. Commit only its lines in `main.rs`, which has unrelated local changes. Verify with `cargo build` in `apps/desktop/src-tauri`, `pnpm typecheck`, and by hand: Download in the desktop app opens the browser and saves the file.

## 5. Checks
- [ ] 5.1 Full pre-commit checks (`cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo nextest run`, `pnpm typecheck && pnpm test`), e2e `downloads.mjs`, and `/impeccable audit` on the button and the two switches. Verify that all pass.
