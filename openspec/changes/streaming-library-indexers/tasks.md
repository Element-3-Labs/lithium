# Tasks

## 1. Server
- [x] 1.1 Migration `0047_library_indexers.sql`: `libraries.indexer_ids`. `api/libraries.rs` accepts it on create and update for streaming libraries only (`400` on a folder library, on unknown ids, or on non-integers), and returns it. Deleting an indexer removes it from every list. Verify with tests in `tests/it/streaming.rs`: create/update/read, the unknown-id `400`, and removal.
- [x] 1.2 `search_all` takes `only`; `accepted`, `check_due` and `any_indexer_free` use the title's library list; an empty or all-disabled list skips the title without a miss. Verify with a test: two mock feeds, a library limited to one, its check searches only that feed, and another library searches both.
- [x] 1.3 `from_releases` keeps each library to its indexers' releases. Verify with a test: an RSS release from feed B adds the movie to the all-indexers library only.

## 2. Web
- [x] 2.1 `LibraryDialog`: the "Indexers" group (All, or Only these with checkboxes; disabled ones marked off; the empty-list note), sent as `indexer_ids`. Then `pnpm generate:api`. Verify with `pnpm typecheck`, and by checking with a D-pad that the radios and checkboxes are reachable.
- [x] 2.2 e2e `streaming.mjs`: limit the library to the script's feed through the dialog, then reopen the dialog and see the choice kept. Verify that it passes in Chrome.
