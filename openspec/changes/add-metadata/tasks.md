# Tasks

## 1. Foundations

- [x] 1.1 Add migration `0004_metadata.sql` (item metadata columns, settings table, `none` status for tracks/videos) and make the scanner insert tracks/videos as `none`; verify migration test and scan tests pass
- [x] 1.2 Add the HTTP client, rate limiter and settings helpers, plus `GET/PUT /settings/metadata`; verify tests: key is write-only, language default, users get 403

## 2. Providers and worker

- [x] 2.1 Implement the TMDB, TVmaze and MusicBrainz/Cover Art Archive clients with injectable base URLs; verify unit tests against a local mock server for search, details, year preference, HTML stripping, Lucene escaping, and no-result cases
- [x] 2.2 Implement the metadata agent (ordering, batches, status transitions, failed retry after 1 h, movies held without key, seasons/episodes from the show, events) and wire it to scans, startup and settings; verify integration tests with a mock server: show+episodes matched without key, movies pending until key set then matched, provider error → failed, unmatched
- [x] 2.3 Verify the rate limiter spaces MusicBrainz calls ≥ 1 s apart with a unit test using paused tokio time

## 3. Images and API

- [x] 3.1 Implement image download, serving with cache headers and width buckets with on-disk resized variants; verify tests: poster served, `width=300` returns 320 px JPEG and is cached, 404 for missing, hidden items 404
- [x] 3.2 Add metadata fields and image URLs to item responses, plus refresh and manual match endpoints; verify tests: matched item fields, manual match to a given id, unknown id 400, refresh resets and rematches

## 4. Docs and integration check

- [ ] 4.1 Document providers, settings and images in `crates/lithium-server/README.md`; verify against the real TVmaze and MusicBrainz APIs with the running binary on a small sample library
- [ ] 4.2 Verify `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test` pass and CI is green
