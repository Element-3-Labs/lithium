## Why
People can queue media but can't keep a collection of it, or build one with someone else on the same server.

## What Changes
- **Playlists** of any media (music, movies, episodes, video clips), saved per person on the server.
- **Sharing by role** with other people on the server: View (play), Add, Edit (also remove and reorder), Manage (also rename and share). The owner also chooses which kinds of media it takes.
- **Who added what**: each entry shows who added it and when, and items others added since a member last opened it count as new.
- **Quick access**: a Playlists section in the sidebar (pinned playlists, a quiet dot for new items) and a Playlists page (covers, search, Mine / Shared with me, a new-playlist form).
- **Adding**: "Add to playlist…" in every item's menu (tiles, title headers, track rows), and "Save" in the queue panel.
- **Playing**: Play, Shuffle and Add to queue; the queue now also plays movies and episodes (full screen, like clips).
- **New API** under `/playlists`.

## Capabilities

### New Capabilities
- `playlists`: playlists, roles, allowed kinds, entries, sharing, and their API.

### Modified Capabilities
- `play-queue`: movies and episodes can be queued; the queue panel saves the queue as a playlist.

## Impact
- Server: migration `0039_playlists.sql`, `api/playlists.rs`, routes in `api/mod.rs`.
- Web: `lib/playlists.ts`, `components/playlists/*`, `pages/playlists/*`, `hooks/useDragReorder.ts` (shared with the queue panel), `ItemMenu`, `QueuePanel`, `QueuePlayer`, `AppNav`, `layouts/Default.tsx`.
