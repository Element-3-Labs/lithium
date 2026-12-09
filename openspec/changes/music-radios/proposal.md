# Proposal

## Why
People want Spotify-like radios: endless music picked from their own library by a few rules, kept next to the live internet stations in a Radio library. Today a smart playlist plays a fixed list and stops at its end, and nothing starts "a radio from this album".

## What Changes
- A Radio library holds **radios** (item kind `mix`) besides stations: a name and **rules** (music libraries, genres, years, favourites only, minimum own rating, played: any / never / not lately, seeds, and a **Familiar ↔ New to you** dial). Owners and admins make, edit and remove them; everyone with the library plays them.
- A radio is a **queue source**, not a stream: the app plays ordinary tracks and asks the server for 10 more (`POST /radio/next`) when 3 or fewer are left. The server draws them at random, weighted by the dial, keeps the same artist apart (3 tracks), and never repeats what the app just played (`exclude`).
- **Start radio** from an artist, album or track (item menu, command palette, voice): seeds widen the pool to the seed's artists, ListenBrainz similar artists (fetched by the server, cached 30 days, skipped offline) and tracks of the seed's genres within ±5 years.
- **Made for you**: ready-made radios computed for each listener (`GET /radio/suggested`): their top genres, Rediscover, New to you, Your favourites, their favourite decades. Admins can save one as a radio.
- A saved radio's tile shows a 2×2 mosaic of its first album covers, composed once on save.
- While a radio plays: no shuffle or repeat, the queue and Skip stay, the bar says "Radio · <name>", and playing anything else ends it.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `web-radio` (from the `webradio` change): Radio libraries also hold radios; new requirements for radios, picking the next tracks, Start radio, Made for you, and playing a radio.

## Non-goals
- Apple TV (a follow-up mirrors it), Subsonic, mood or tempo filters (no audio analysis), "not for this radio" thumbs down.

## Impact
- Server: migration 0079 (`mixes`, `similar_artists`), `src/radio/mix.rs` (rules, picking, suggestions, mosaic), `metadata/listenbrainz.rs` (similar artists), `src/api/radio.rs` (next, suggested, mix CRUD), `ItemKind::Mix`, `Item.mix_rules`; API client regenerated.
- Web: the Radio library page (Made for you row, radios in the grid), StationDialog's "Make a radio" tab, Start radio in item menus / palette / voice, the queue's radio refill, the music bar.
- e2e `apps/web/tests/e2e/radio.mjs`.
