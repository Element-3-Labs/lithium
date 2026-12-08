# Proposal

## Why
People want to listen to web radio in Lithium the way they listen to their music: from a library, on every app. Today Lithium only plays files from folders and titles from indexers; a radio station is neither.

## What Changes
- A new library kind, **Radio**: no folders; it holds **stations** (an item of kind `station` with a stream URL, logo, homepage, country, genres, codec and bitrate).
- Owners and admins fill it two ways: **search a station directory** (Radio Browser, through the server; its address is a setting, `LITHIUM_RADIO_BROWSER_URL`) and add a result, or **enter a station themselves** (name, stream URL, logo, homepage, genres). They can edit and remove stations. Adding checks the stream answers and resolves `.pls`/`.m3u` playlists to the stream inside.
- Everyone with access to the library sees its stations and plays them. A station plays straight from its own URL in the music player's **live** mode: "Live" instead of time and scrubber, no seeking, no progress saved, no crossfade; previous/next move between the library's stations.

## Capabilities

### New Capabilities
- `web-radio`: Radio libraries, stations, the directory search, adding/editing/removing stations, and live playback.

### Modified Capabilities
None at requirement level: the library list, items listing and the music player gain the radio kind without changing their behaviour for other kinds.

## Non-goals
- Relaying streams through the server (stations play from their own URL; an `http://` station can't play on an `https://` page, and the player says so).
- "Now playing" song titles (ICY metadata), recording, schedules.
- Subsonic internet radio endpoints, the Apple TV app.
- People other than owners and admins adding stations.

## Impact
- Server: migration 0077 (`libraries.kind` gains `radio`, `stations` table), `src/radio.rs` (directory search, stream check and playlist resolving), `src/api/radio.rs` (search, add, edit, remove), `Item` gains station fields, scan/analysis/organize skip radio libraries, `ProviderUrls.radio_browser`.
- Web: the Radio kind in the library dialog, the station grid and Add station dialog on the library page, live mode in the queue, music bar, full-screen player and Media Session.
- API client regenerated; docs (PRD, site, server README); e2e `apps/web/tests/e2e/radio.mjs`.
