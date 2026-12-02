# Design

## Context
See proposal.md for why. What exists (server paths under `crates/lithium-server/src`):

- **Per-person permissions:** `users.requests` (migration `0035`) is read through `auth.rs` `USER_COLUMNS` into `User`, and set by `PATCH /users/{id}` in `api/users.rs` with a `coalesce` update. The web `UserDialog.tsx` edits it; `isRemote` marks friends' accounts.
- **Server-wide values:**
  - The `settings` key/value table (migration `0004`, written e.g. in `api/hooks.rs`).
  - `GET` and `PUT /settings/server` (`api/server_settings.rs`, admins), shown in `pages/server/[key]/settings/server.tsx` (sections with a `Switch`).
- **Visibility:**
  - `items::visible_item(state, &CurrentUser, id)`: library access plus age limit.
  - `library::age_filter(item, max_age)`: an SQL condition that looks up the rating through up to two parents.
  - Items nest by `items.parent_id`: show → season → episode, and artist → album → track. `index_number` orders seasons, episodes and tracks.
- **Serving files:** `stream::session_file`'s `file` branch already serves local files (`ServeFile`, with ranges), network shares (`share::loopback::respond`) and torrents (`acquire::streaming::respond`).
- **Capability URLs:** playback session ids authorize their own URLs, and the public router lists them.

## Goals / Non-Goals
**Goals:**
- One rule for who can download (server switch AND the person's permission), visible to apps as `me.can_download`.
- Downloads never bypass library access or age limits.
- Original bytes, streamed. No temporary ZIP on disk, so a 100 GB season costs no disk space.

**Non-Goals:** see proposal.md.

## Decisions
1. **Storage:**
   - Migration `0042_downloads.sql` adds `users.downloads INTEGER` (nullable).
   - `NULL` means the default for the account kind, so the default stays right for accounts created by any path (invites, federation, setup) without touching them.
   - The server switch is the `settings` row `media_downloads` (`'true'` or absent).
2. **`User` gains two fields**, computed in `USER_COLUMNS`:
   - `downloads`: `COALESCE(users.downloads, users.kind = 'local')`;
   - `can_download`: `downloads AND EXISTS (SELECT 1 FROM settings WHERE key = 'media_downloads' AND value = 'true')`.

   They come with every user response, including `/me`, at no extra request.
3. **`PATCH /users/{id}`** gains `downloads: Option<bool>`, with the same rights and `coalesce` update as `requests`. Remote accounts are allowed, since only role and password are refused for them.
4. **`PUT /settings/server`** gains `downloads: Option<bool>`; `GET` returns it.
5. **Links (`api/media_downloads.rs`):**
   - **`POST /items/{id}/download`:**
     - It checks `current.user.can_download` (`403` with "Downloads are off for you on this server.") and `visible_item` (`404`).
     - It collects the files. For a playable item, the first file by path. For a container, a recursive CTE over `parent_id` keeps the playable descendants that pass `age_filter` (library access is the parent's), ordered by `(season index, index_number, sort_title)`, with each one's first file by path.
     - Each file gets an archive path: the container's title, then for episodes their season's folder (`Season NN`), then the file's own name.
   - **Tokens:** a `Downloads` map in `AppState` (`Mutex<HashMap<String, Link>>`, where `Link` is `{ user_id, name, files: Vec<(archive path, file path, size)>, expires }`), with a random 128-bit token. Expired links are dropped on each insert.
   - **The answer:** `{ url: "/api/v1/download/{token}", name, size, files }`. `size` is the sum of the files' sizes (`media_files.size`).
6. **Download (`GET /download/{token}`, public):**
   - **One file:** the same three branches as `session_file` (factored into a `serve_original(state, path, headers)` helper used by both), plus `Content-Disposition: attachment; filename="<ascii>"; filename*=UTF-8''<percent-encoded>`.
   - **Several files:** `zip::stream(files, open)`, a small store-only ZIP64 writer in `src/zip.rs`. For each file it writes:
     - a local header (with the general-purpose bit 3 data descriptor, the UTF-8 name flag, and ZIP64 extra sizes);
     - the bytes, read as a stream (local file, share loopback or torrent), with `crc32fast` computed on the way;
     - a ZIP64 data descriptor.

     At the end it writes the central directory with ZIP64 records and the end records. The response is `application/zip`, with an attachment name and no length.
   - **Names:**
     - path separators, `..`, control characters and `<>:"\|?*` are replaced;
     - each part is trimmed and kept to 200 bytes;
     - duplicates get ` (2)`.
   - The link stays usable for its 10 minutes, for reconnects and range requests. It isn't single-use, because a browser may ask twice (HEAD, then GET, or a resume).
7. **Web:**
   - **`DownloadButton`** (title header) calls the link endpoint, then triggers the browser download: a hidden `<a href={absolute(url)} download>` clicked once.
     - In the desktop app it calls `invoke('open_download', { url })` instead.
     - It shows the size, and nothing when `!me.can_download` or `isTv()`.
     - The same call backs a "Download" item in the track and episode rows' existing menus.
   - **Settings:**
     - `settings/server.tsx` gets a **Downloads** section with a `Switch`.
     - `UserDialog` gets a "Can download media" `Switch`. Its initial value is the user's `downloads`, and it shows "Downloads are off on this server." when the server switch is off (read from `GET /settings/server`, which the dialog's admin context can call).
8. **Desktop:** an `open_download(url)` Tauri command that checks the URL is `http(s)` and runs the system opener (`open` on macOS, `xdg-open` on Linux, `cmd /c start` on Windows) with `std::process::Command`. No plugin is needed.

## Risks / Trade-offs
- **No ZIP resume:** a dropped 50 GB season download restarts. Accepted (non-goal); single files resume.
- **A token in a URL** can be shared for 10 minutes. It's 128 random bits, works for one person's chosen files only, and expires. That's the same model as playback sessions.
- **Load:** a big ZIP streams for a long time. It reads files sequentially and holds no conversion slot. Network shares read through the existing loopback, like playback.
- **The desktop app opens the system browser:** a small context switch, but downloads land where the person expects them (the browser's Downloads), with the browser's progress and resume.
- **The ZIP format must be exactly right:** unit tests check the structures against `unzip -t` (when present) and a parser in the test, including a ZIP64 entry larger than 4 GB built from a fake reader.

## Migration Plan
Migration `0042` adds a nullable column, so existing accounts keep their default (local yes, friends no). The switch is absent, so off. Rolling back leaves an unused column.
