# Tasks

## 1. Server

- [x] 1.1 `GET /api/v1/search` and `GET /api/v1/items/lookup` (`api/search.rs`), with tests (`tests/search.rs`) and the regenerated API client. Verify: `cargo test --test search --test api`.

## 2. Client foundation

- [x] 2.1 `lib/servers.ts` (registry, `api(key)`, `absolute(key, path)`, per-server unauthorized handling, migration from the single-server keys); per-server events, images, sessions and libraries; `lib/titles.ts` with unit tests. Verify: `pnpm --filter web typecheck test`.

## 3. Pages

- [x] 3.1 Connect / add a server / Settings → Servers; navigation with labelled libraries, Search and the Server menu. Verify: typecheck; manual check with two servers.
- [x] 3.2 Home (merged), `libraries/[server]/[id]`, `title/[ref]` with `SourcePicker`, `people/[server]/[id]`, `search`; `MediaPlayer` and `SubtitleSearch` per server. Verify: typecheck; two-server e2e.
- [x] 3.3 Administration under `server/[key]/…`; guard by role on that server; item management only for that server's admins. Verify: smoke test updated and passing.

## 4. End to end

- [x] 4.1 `tests/e2e/multiserver.mjs` with two servers (labels, one search result with 2 sources, source picker, progress saved where played, Server menu only for admins); smoke, app-mode and file-mode tests updated and passing. Verify: all pass.
