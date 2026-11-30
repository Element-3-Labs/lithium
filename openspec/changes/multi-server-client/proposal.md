# Proposal

## Why

People often watch from more than one Lithium server: their own, a friend's, a family member's. Many have no server of their own at all. The web UI, and so every app built on it, talks to one server. A second server means signing out and in again, and the same film on two servers looks like two unrelated items. Server administration is mixed into the viewer's navigation. (PRD G10, G12, FR-13, FR-15.)

## What Changes

- **Several servers on one device.** The web UI keeps a list of servers on the device (no Lithium account anywhere), each with its own sign-in. The server that serves the page, if any, is the first entry. You add one with "Add a server" (address, then that server's sign-in), and remove it in Settings → Servers. A server that refuses its sign-in asks for it again on its own; the others keep working.
- **Merged content.**
  - **Home:** "Continue watching" draws from every server, and the library shelves come from every server.
  - **Navigation:** the Browse list shows every library. When there is more than one server, each library shows its server's name ("Movies · Claudy").
- **One page per title.**
  - Movies, shows, artists and albums open on one page, whichever servers have them. Titles are matched by their provider ids (TMDB, IMDb, TheTVDB, TVmaze, MusicBrainz).
  - Shows merge seasons and episodes across servers.
  - Play uses the only source when there is one. Otherwise it asks which source to play: server, library and version (resolution, HDR, size), each with its own resume position.
  - The page shows the most recent progress across servers; playing saves progress on the server played from.
- **Search.** A search across every server, one result per title, with the number of sources.
- **Server menu.** Administration (libraries, users, wanted, calendar, downloads, server settings) moves to a "Server" menu, shown when the person is owner or admin on at least one of their servers. Each server is administered on its own. Personal settings (account, preferences, devices) stay under Settings, per server.
- **Server API.** `GET /api/v1/search?q=`: titles across the libraries the user can see. `GET /api/v1/items/lookup?tmdb=…`: this server's items with a given provider id.

## Non-goals

- Linking devices (sharing a device's servers with another device) is change `link-devices`. Discovering devices nearby is change `nearby-devices`.
- Servers reachable only through the peer-to-peer tunnel (iroh): a later change for the apps. Servers must be reachable over HTTP(S) here.
- The Apple TV app keeps one server for now (it mirrors this UI in a follow-up).
- Merging watch history across servers: each server keeps its own.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `web-ui`: "Navigation shell and setup checklist", "Browse and play"; adds "Several servers", "One page per title", "Search", "Server administration".
- `library-browsing`: adds "Search across libraries" and "Lookup by provider id".

## Impact

- **Server:** `crates/lithium-server/src/api/search.rs` (new) and its routes; `tests/search.rs`; `packages/api-client` (regenerated).
- **Web UI (`apps/web/src`):**
  - `lib/servers.ts` replaces `lib/connection.ts`'s single server;
  - per-server events, images, sessions and libraries;
  - routes `title/[ref]`, `libraries/[server]/[id]`, `people/[server]/[id]`, `search`, `server/[key]/…`;
  - new `SourcePicker`;
  - `AppNav`, `MediaPlayer`, `SubtitleSearch`, `PosterTile`, `CastRow`.
- **Tests:** the smoke test and the app-mode test update for the new routes; new `tests/e2e/multiserver.mjs` with two servers.
