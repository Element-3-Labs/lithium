# Tasks

## 1. Server
- [x] 1.1 Migration `0120_personal_plex.sql`: `app_connections.owner_user_id`, one per person.
- [x] 1.2 `api/my_plex.rs`: `/me/plex` (get, change, disconnect), `/me/plex/pin`, `/me/plex/servers`, `/me/plex/playlists`, `/me/plex/sync`.
- [x] 1.3 `connections/plex.rs`: a personal row reaches its chosen server with its access token; no collections; no dated history from a server it doesn't own (a note says so).
- [x] 1.4 Titles in a library a person can't see stay out of their account (`Sight` in `connections/plex.rs`), for both kinds of connection.
- [x] 1.5 The admin views (`api/connections.rs`, `api/warnings.rs`) leave personal rows out.
- [x] 1.6 Test `connections::a_person_imports_their_own_plex_to_their_account_only`; the API client regenerated.

## 2. Apps
- [x] 2.1 `packages/core/src/syncResult.ts` (`resultSummary`, with a test).
- [x] 2.2 Web: `components/settings/PlexImport.tsx` in Watch history; `components/connections/plex.tsx` shared with the admin card.
- [x] 2.3 Apple TV: `components/settings/PlexImport.tsx` (the code and its QR code).

## 3. Website
- [x] 3.1 `src/data/catalog.ts`, `content/features/automation.yaml`, `content/docs/connections.md`.

## 4. e2e
- [x] 4.1 `apps/web/tests/e2e/plex-import.mjs`: Rita signs in with a stand-in Plex, picks the shared server and a playlist, imports; Heat is watched on her account only, the playlist is hers, the admin's list doesn't show it; Disconnect. `plex-sync.mjs` again.
