## 1. Server
- [x] 1.1 Migration: `indexers.seed_both`, `remove_when_done`, `upload_limit`
- [x] 1.2 `seeding_done` and `seed_goal` take either/both from the indexer; unit tests for either
- [x] 1.3 Remove when done per indexer (LEFT JOIN, global fallback)
- [x] 1.4 Per-torrent upload cap when adding and re-adding; re-add capped downloads after the engine starts and when a cap changes
- [x] 1.5 Indexer API: the three fields in, out, validated; server tests
- [x] 1.6 Regenerate the API client

## 2. Web
- [x] 2.1 Indexer dialog: a Sharing section on every indexer (choices, Custom with both/either), Leave the list, Upload limit

## 3. Website and tests
- [x] 3.1 Website: the downloads feature page, the catalog and the indexers docs
- [x] 3.2 e2e `apps/web/tests/e2e/indexer-sharing.mjs`: set a tracker's sharing, leave-the-list and upload cap, reopen and see them kept
