# Tasks

## 1. Server

- [x] 1.1 Migration 0079: `mixes`, `similar_artists`; `ItemKind::Mix`; `Item.mix_rules`.
- [x] 1.2 `src/radio/mix.rs`: `MixRules` and its checks, `next_tracks` (weighted draw, artist spacing, relaxing), seeds, suggested radios, mosaic poster.
- [x] 1.3 `metadata/listenbrainz.rs`: similar artists, cached 30 days, working offline.
- [x] 1.4 `src/api/radio.rs`: `POST /radio/next`, `GET /radio/suggested`, `POST /libraries/{id}/mixes`, `PATCH`/`DELETE /mixes/{id}`; routes, scopes, admin marks; regenerate the API client.
- [x] 1.5 `tests/it/radio.rs`: rules validation, filters, exclude, spacing, the dial, access, offline seeds, suggestions, admin-only CRUD and the mosaic.

## 2. Web

- [x] 2.1 Queue: `radio` source, refill at 3 left, `afterEnd` never pauses a radio, anything else played ends it; core unit tests.
- [x] 2.2 Music bar: "Radio · <name>", no shuffle or repeat.
- [x] 2.3 Radio library page: Made for you row (play; Save for admins), radios in the grid with mosaic tiles, Edit and Remove.
- [x] 2.4 StationDialog: Make a radio tab with preview; edit a radio.
- [x] 2.5 Start radio in item menus, the command palette and voice.

## 3. Checks

- [x] 3.1 e2e `apps/web/tests/e2e/radio.mjs` (Made for you, play and Skip, refill, Make a radio with preview and mosaic, play it, Start radio from an album, no shuffle or repeat) passes in Chrome.
- [x] 3.2 Pre-commit checks pass.
