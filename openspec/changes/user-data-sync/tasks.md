# Tasks

## 1. Server: the sync store and its API

- [x] 1.1 Migration 0073 (`user_sync`, `playlists.sync_id`, MusicBrainz index, backfill of settings, history, Favorites/Later and manual playlists); verified by a `db.rs` test upgrading a populated 0072 database.
- [x] 1.2 `src/sync.rs`: refs (`REF`, `resolve`), `touch`, `apply` (newest wins, tie keeps, validation per key), native application, pending entries and `apply_pending`, `me.synced`; unit tests for ref parsing.
- [x] 1.3 `GET`/`PUT /api/v1/me/sync` with OpenAPI, routed in `api/mod.rs`; integration tests in `tests/it/sync.rs`: newer wins and tie keeps, applied entry updates the native table, unknown ref pending then applied after the title arrives, tombstone removes a favorite, own data only, read token can't write, `after` returns only new changes.

## 2. Server: every write path stamps

- [x] 2.1 Settings: `PATCH /me`, `PATCH /users/{id}` and household people (profile fields), equalizer, sidebar, notification switches, photo; test that `PATCH /me` stamps.
- [x] 2.2 History: progress (online, offline, casting), watched/unwatched, Plex import; other local copies follow; test.
- [x] 2.3 Playlists: Favorites/Later diff, manual playlist create/edit/reorder/delete, Later's "finished" removal; tests.
- [x] 2.4 `apply_pending` after scans and metadata runs; regenerate the API client; full server checks pass.

## 3. Client: the app keeps every server up to date

- [ ] 3.1 `lib/userSync.ts`: cursor-per-pair rounds, newest per key, device preferences as a source; vitest for three servers' pushes and the one-year case.
- [ ] 3.2 Triggers (after `loadSession`, sign-in, server back, `me.synced` debounced) and refreshing the user, sidebar and equalizer after a round.
- [ ] 3.3 Remove `mirrorProgress`; Home layout, crossfade, subtitle size and rating preferences become synced account settings; household stops re-sending language on retries; vitest passes.
- [ ] 3.4 Settings → Servers shows "Your data: up to date" or "Last copied …" per server; settings scope labels; e2e `tests/e2e/user-sync.mjs` (two servers) passes with `multiserver` and `home`.

## 4. Docs

- [ ] 4.1 Docs page "Your data on every server"; update pages saying equalizer/sidebar are kept on one server.
