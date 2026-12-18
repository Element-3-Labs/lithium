# Proposal

## Why
Every enabled indexer is searched for everything. Trackers specialise: someone wants movies and shows from one tracker and music from another, or one library (e.g. 4K films) filled from a single tracker. Today the only per-library indexer choice is on streaming libraries; there is no per-media-type choice at all. Implements FR-5 (monitoring and automatic acquisition) and the W5 library management settings.

## What Changes
- Each indexer gets **"Use for"**: Movies, Shows, Music (none checked: everything, the default). An indexer is not searched for a media type it isn't used for.
- Folder libraries, like streaming libraries already, choose **which indexers they download from** (all by default). Searches for a library's wanted titles (automatic and manual) only use those indexers.
- An indexer is searched only when both allow it.
- The indexer list shows the media types of a limited indexer; the library's indexer list flags indexers not used for the library's media type.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `indexers`: an indexer's media types, and release searches skipping indexers not used for the searched type.
- `monitoring`: searches for a wanted title use only its library's indexers.

## Impact
- DB: one column `indexers.media` (JSON list, default empty). `libraries.indexer_ids` is now read for folder libraries too.
- API: `media` on indexer create/update/list; `indexer_ids` on folder library create/update. Regenerated `packages/api-client`.
- Server: `api/indexers.rs` (`search_all`), `acquire/monitor.rs`, `api/wanted.rs`, `api/libraries.rs`.
- Web: indexer dialog and list (`settings/indexers.tsx`), library dialog (`LibraryDialog.tsx`).
- Website: catalog entries and feature-page points.
- Other apps: indexer and library settings are server settings, edited only in the web UI (wrapped by desktop); Apple TV has none. Nothing to mirror.

## Non-goals
- Exposing raw Torznab category ids in the UI.
- Per-quality-profile or per-title indexer choice.
- Media types beyond what Lithium monitors (movies, shows, albums).
