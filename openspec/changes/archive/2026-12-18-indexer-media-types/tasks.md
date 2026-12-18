# Tasks

## 1. Indexer media types (server)
- [x] 1.1 Migration `0115_indexer_media.sql` adds `indexers.media`; `media` on indexer list/create/update with 400 on unknown types; verified by an integration test in `tests/it/` (set, read back, reject `books`).
- [x] 1.2 `search_all` skips indexers not used for the query's kind (pure `serves(media, kind)` helper, unit-tested); integration test: an `album`-only stub indexer isn't queried for a movie search, and is for a text search.
- [x] 1.3 Regenerate `packages/api-client`; `pnpm typecheck` passes.

## 2. Library indexers for folder libraries (server)
- [x] 2.1 Folder libraries accept `indexer_ids` on create/update (validated as for streaming); wanted rows carry the library's list and monitor + wanted manual search pass it to `search_all`; integration test: a library limited to stub A never queries stub B; a 400 on an unknown id.

## 3. Web UI
- [x] 3.1 Indexer dialog: "Use for" checkboxes (Movies, Shows, Music; none: everything), list row summary; e2e `apps/web/tests/e2e/indexer-media.mjs` passes.
- [x] 3.2 Library dialog: shared `LibraryIndexers` picker for streaming and download-enabled folder libraries, with "(not used for …)" notes and the no-indexer warning; e2e `apps/web/tests/e2e/library-indexers.mjs` passes, and `streaming.mjs` still passes.
- [x] 3.3 `/impeccable audit` on both dialogs; fixes applied.

## 4. Website
- [x] 4.1 `apps/site`: catalog entries (media types per indexer; each library chooses its indexers) and points on the downloads / automation feature pages; site build passes.

## 5. Checks
- [x] 5.1 `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo nextest run`, `pnpm typecheck && pnpm test`, and the e2e scripts above pass.
