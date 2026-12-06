# Proposal

## Why

Streaming a torrent fetches its pieces out of order. Many private trackers forbid that and ban accounts that do it. Today every indexer's releases can be streamed: by streaming libraries, and by "Play" on an unfinished download. Admins need to say, per indexer, whether its torrents may be streamed.

## What Changes

- **Indexers gain "Allow streaming"** (`allow_streaming`). New feeds allow it. New sites allow it unless their definition says `type: private`. Existing private sites are switched off by the migration. The admin can change it on any indexer.
- **Streaming libraries** search only indexers that allow streaming: availability checks, plays and kept copies. A streaming library needs an enabled indexer that allows streaming. When an indexer stops allowing streaming, the titles whose release came from it look for another release at once.
- **Playing an unfinished download** from an indexer that doesn't allow streaming is refused with `409`. Once the download has finished, it plays from disk as before.
- **Web:**
  - the indexer form gets an "Allow streaming" switch, in the main form;
  - the Downloads page disables Play on such unfinished downloads and says why;
  - the library dialog marks indexers that don't allow streaming and doesn't offer them.

## Non-goals

- Stopping streams already running when the setting changes. They finish, and nothing new starts.
- Detecting whether a Torznab feed is private: the feed doesn't say, so the admin decides.

## Impact

- Server: migration `0068_indexer_streaming.sql`, `api/indexers.rs` (`search_all` gains `streaming`), `acquire/availability.rs`, `api/libraries.rs`, `api/downloads.rs`, `acquire/torrents.rs` (`Download.streaming_allowed`).
- Web: `settings/indexers.tsx`, `downloads.tsx`, `LibraryDialog.tsx`; the generated API client.
