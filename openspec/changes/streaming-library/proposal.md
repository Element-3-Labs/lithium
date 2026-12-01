# Proposal

## Why
Lithium reads media from local folders and SMB shares (FR-3, W1/W2), but the third source in FR-3, "Torrent (embedded engine) — read (streaming)", only works for admins, one download at a time (`torrent-streaming`). People want a library that holds what their own indexers can find and plays it on demand, browsable and searchable like any other library, without downloading first. The core must stay content-neutral (PRD §6, §10): the user brings every indexer.

## What Changes
- **A library's source:**
  - A movies or shows library can now take its titles from **the server's indexers** instead of folders: a *streaming library*. It has no folders and is never scanned.
  - Admins create one only once an indexer exists, after a one-time notice (PRD §10).
- **Catalog:** the library fills itself with titles from metadata, stored as ordinary items (with episodes for shows). It draws on:
  - the metadata providers' popular, trending and upcoming lists, refreshed daily;
  - the indexers' RSS feeds, matched to titles;
  - any title someone asks for, from Discover, Search or Calendar.
- **Availability:**
  - A background checker searches the indexers for each title by its ids and keeps the best release that passes the library's quality profile.
  - Only titles with a playable release are visible.
  - Searches are rate-limited per indexer (**new: a search budget per indexer**), with backoff.
- **Playing:**
  - Anyone who can see the library presses Play. The server resolves a release, adds it to the torrent engine, fetches only the file being played, and streams it into the usual playback (direct play or transcode, resume, watched state).
  - A release that doesn't start falls back to the next.
  - Streams are cleaned up after a while.
  - Admins can **Keep a copy** into a folder library.
- **UI:**
  - the library dialog's source choice, a "Streams" badge, the release's quality and seeders on the title page;
  - "Finding a source…" / "Connecting to peers…" while starting;
  - Settings for the search budget and the stream cache.
- **Torrent engine:** a torrent can download only chosen files (needed so one episode of a season pack doesn't fetch the whole pack).

## Capabilities

### New Capabilities
- `streaming-library`: covers a library whose titles come from metadata and whose files come from the server's indexers. That includes its catalog, the availability checks, playing by streaming, cleanup and Keep a copy.

### Modified Capabilities
- `libraries`: a library has folders *or* the indexer source. A streaming library has no folders and isn't scanned; the library response says which source it has.
- `indexers`: a search budget per indexer for background searches, with backoff after failures and challenges.
- `torrent-streaming`: a stream fetches only the file being played.

## Non-goals
- Music, other-video or mixed streaming libraries (movies and shows only).
- Mixing folders and indexers in one library, or playing "the best of local and stream" (FR-3's multi-source item); a later change.
- Usenet streaming, debrid and Stremio-style addon sources (PRD §6, later).
- Shipping any indexer, tracker definition or content list in the core.
- Native apps (Apple TV) beyond what the shared web UI and API give them.

## Impact
- **Server:**
  - Migration `0039`: `libraries.source`, `items.unavailable`, the `availability` table, `indexers.searches_per_hour`, and the `downloads` stream columns.
  - `library` (visibility, no scans for streaming libraries), `api/libraries.rs`, `metadata/tmdb.rs` (list functions) and `metadata/tvmaze.rs`.
  - A new `acquire/catalog.rs` and `acquire/availability.rs` (jobs in the monitor queue).
  - `api/indexers.rs` (`search_all` takes a budget), `acquire/torrents.rs` (file selection, stream downloads, cleanup), and a new item playback endpoint next to `api/stream.rs`.
- **Web:** `LibraryFields`, `LibraryDialog`, `LibraryCard`/`LibraryStatus`, the title page and player start, the Settings pages for indexers and downloads, and the generated API client.
- **Tests:**
  - Integration tests reuse the fake Torznab fixtures (`tests/it/monitoring.rs`, `indexers.rs`) and the local seeder (`tests/it/downloads.rs`).
  - A new e2e script, `streaming.mjs`.
