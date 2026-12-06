# Tasks

## 1. Server
- [x] 1.1 Migration `0068_indexer_streaming.sql`: `indexers.allow_streaming` (default 1), and existing private sites set to 0. `api/indexers.rs`: read, create (feeds: true; sites: false when `type: private`) and update. Verify in `tests/it/indexer_catalog.rs`: the public site allows streaming, the private one doesn't.
- [x] 1.2 `search_all(…, streaming)`: availability passes `true`, other searches `false`. `any_indexer_free` and `check_streaming` count only indexers that allow streaming. Turning it off resets the titles available from that indexer to `pending`, due now, and requests the checker. Verify in `tests/it/streaming.rs`: no library without an indexer that allows streaming; a title available from "B" becomes unavailable when "B" stops allowing streaming.
- [x] 1.3 `POST /downloads/{id}/playback`: `409` for an unfinished download from such an indexer. `Download.streaming_allowed` in the list. Verify with the same test.

## 2. Web
- [x] 2.1 `settings/indexers.tsx`: the "Allow streaming" switch for feeds and sites (not Usenet), on create and edit. `downloads.tsx`: Play disabled, with the reason. `LibraryDialog.tsx`: indexers that don't allow streaming are marked and can't be chosen. Then `pnpm generate:api`. Verify with `pnpm typecheck`, and with the indexers and downloads e2e in Chrome.
