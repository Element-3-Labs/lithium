# Tasks

## 1. Server

- [x] 1.1 Migration 0077: `libraries.kind` allows `radio` (table rebuild), `stations` table.
- [x] 1.2 `LibraryKind::Radio`, `ItemKind::Station`; scan, analysis and organize skip radio libraries; library create accepts radio without folders.
- [x] 1.3 `src/radio.rs`: directory search (Radio Browser, `ProviderUrls.radio_browser` / `LITHIUM_RADIO_BROWSER_URL`), stream check and playlist resolving; unit tests for playlist parsing.
- [x] 1.4 `src/api/radio.rs`: `GET /radio/search`, `POST /libraries/{id}/stations`, `PATCH`/`DELETE /stations/{id}`; `Item` station fields; routes; regenerate the API client.
- [x] 1.5 `tests/it/radio.rs`: library, search, add from directory, add by hand, playlist URL, unreachable, duplicate, edit, remove, users get 403 but see stations.

## 2. Web

- [x] 2.1 The Radio kind in the library dialog (no folders, no source) and its icon.
- [x] 2.2 Library page: station grid, Add station dialog (Search / Enter it yourself), Edit and Remove for admins.
- [x] 2.3 Live playback: station queue entries, music bar and full-screen player "Live", no seek in Media Session, no progress, no crossfade, error messages; unit tests.

## 3. Docs and e2e

- [x] 3.1 PRD, site docs, server README.
- [x] 3.2 e2e `apps/web/tests/e2e/radio.mjs` (fake directory and fake stream in `run.mjs`) passes in Chrome.
- [x] 3.3 Pre-commit checks pass.
