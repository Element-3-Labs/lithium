# Tasks

## 1. Data and libraries
- [ ] 1.1 Migration `0039_streaming_library.sql`:
  - `libraries.source` (+ `catalog_lists`, `catalog_rss`) and `items.unavailable`;
  - the `availability` and `catalog_names` tables;
  - `indexers.searches_per_hour`, and `downloads.purpose` / `item_id` / `last_played_at`.

  Verify: `cargo nextest run` passes on a migrated test database, and existing rows default to folders / download / visible.
- [ ] 1.2 `api/libraries.rs`:
  - accept `source` on create (movies/shows only, no folders, an enabled indexer required, `400` reasons) and return it in the library response;
  - stats for streaming libraries count visible items and no files.

  Verify with new tests in `tests/it/libraries.rs` covering the spec's three create scenarios and the card scenario.
- [ ] 1.3 The scanner never touches streaming libraries: the scan loader, scheduler and watchers skip them, and `POST …/scan` answers `409`. Verify with a guard test: file-less items in a streaming library survive every scan entry point.
- [ ] 1.4 `item_visible` gains `unavailable = 0`, plus an admin-only listing parameter for "Not available". Verify with tests that folder-library listings are unchanged, and that an unavailable item is hidden from items, search, home, calendar and `items/present`, and answers `404`.

## 2. Search budget
- [ ] 2.1 Per-indexer token bucket and backoff (`Origin::Background` / `Person`):
  - `search_all` takes the origin;
  - `PATCH /indexers/{id}` accepts `searches_per_hour` (1–1000);
  - the indexer response says when it searches again.

  Verify with tests in `tests/it/indexers.rs` on the existing `mock`: the budget is spent, then skipped; 429 with `Retry-After`; a person's search goes through.
- [ ] 2.2 Indexer settings UI: "Searches per hour" under Advanced, and "Resting until …" in the list. Verify with `pnpm typecheck` and by eye with a D-pad.

## 3. Catalog
- [ ] 3.1 Add titles:
  - `acquire/catalog.rs` `add_title` (provider ref as `match_key`, pending metadata, picked up by the metadata agent) and `POST /libraries/{id}/titles` for anyone who can see the library;
  - for shows, season and episode items synced from TVmaze after matching.

  Verify with tests: adding a movie and a show (with seasons and episodes), adding the same title twice, and no access → 404.
- [ ] 3.2 Provider lists: `tmdb::list` (trending, popular, top rated, now playing, upcoming, on the air), TMDB shows → TVDB → TVmaze, the TVmaze schedule without a key, and a daily `Job::Catalog`. Verify with unit tests on list parsing against fixture JSON, and an integration test with a stubbed provider base URL.
- [ ] 3.3 RSS matching into streaming libraries, through metadata search with the `catalog_names` cache. Verify with a test extending the fake Torznab feed in `tests/it/monitoring.rs`: a release on the feed adds its show; a second one with the same name does no second lookup; a wrong year adds nothing.

## 4. Availability
- [ ] 4.1 `acquire/availability.rs`:
  - `Job::Availability`: due titles, searched by id within budgets and judged with the library's profile and minimum seeders;
  - the `availability` record, the `items.unavailable` flag, and the 1 h / 7 d / 1-7-30 d schedule.

  Verify with tests using the fake indexer: found → visible with quality and seeders; nothing → hidden, with the next check a day later; an on-demand title is checked at once.
- [ ] 4.2 The `stream` field on `ItemDetail` (state, quality, seeders, checked at). Verify with an API test and the regenerated client (`pnpm generate:api`, `pnpm typecheck`).

## 5. Playing
- [ ] 5.1 Torrent engine:
  - `NewDownload.purpose`, stream downloads reused by infohash;
  - after metadata, `only_files` / `update_only_files` to fetch only the selected files (librqbit 9.1).

  Verify with a test in `tests/it/downloads.rs` with a two-file torrent from the local seeder: only the selected file completes; selecting the second adds it.
- [ ] 5.2 Factor `start_torrent_playback` out of `api/downloads.rs` `play`, and add `POST /items/{id}/playback`:
  - resolve (stale → search with `Origin::Person`), pick the file by parsed season and episode, probe, decide, transcode;
  - `item.stream` events, a 60 s watchdog with up to 3 releases, `503` with the reason, a 3-minute overall limit.

  Verify with integration tests against the local seeder: a movie plays (direct and transcoded), a dead first release falls back to a seeded one, no access → 404, and the progress PUT resumes the item.
- [ ] 5.3 Stream cache: an hourly `Job::StreamCache` (idle days, size cap, seeding rules, never while playing), and the settings `stream_cache_days` / `stream_cache_gb`. Verify with tests: an old idle stream is removed with its data; a playing or still-seeding one is kept; the cap removes the oldest first.
- [ ] 5.4 Keep a copy: `POST /items/{id}/keep` (admins; item or season) turns the stream into a download for the chosen folder library, and `import::pending` covers library-targeted downloads. Verify with a test: a kept movie completes from the local seeder and is imported into the folder library with its usual name.

## 6. Web
- [ ] 6.1 Library dialog:
  - the *Where* choice for movies and shows, shown only when an enabled indexer exists, with catalog switches and the profile;
  - the one-time notice (server setting), with Save disabled until it's confirmed.

  Cards and status show "Streaming · N titles", and admins get the "Not available" filter. Verify with `pnpm typecheck`, and e2e `streaming.mjs` steps for create and notice.
- [ ] 6.2 Title page and player:
  - the "Streams · quality · seeders" / "Checking sources…" badge;
  - Play through `/items/{id}/playback`, with the `item.stream` states in the player's loading overlay and the failure reason;
  - Keep a copy in the item menu for admins.

  Verify with e2e: play a streamed movie from the test seeder and see the states.
- [ ] 6.3 "Add to <streaming library>" in the DiscoverTile, CalendarEntry and NotHere menus and title page, when a visible streaming library of that kind exists. Verify with e2e: add a movie from Discover, it gets checked, and Play streams it.

## 7. Integration checks
- [ ] 7.1 e2e `apps/web/tests/e2e/streaming.mjs` end to end in Chrome, with a fake Torznab feed and the local seeder (create, catalog, browse, search, play, Keep a copy, D-pad on the new controls), plus `home.mjs`, `discover.mjs` and `calendar.mjs`. Verify that all pass.
- [ ] 7.2 Full pre-commit checks (`cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo nextest run`, `pnpm typecheck && pnpm test`) and `/impeccable audit` on the new UI. Verify that all pass.
