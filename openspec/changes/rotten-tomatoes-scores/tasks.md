## 1. Server: the OMDb pass
- [x] 1.1 Migration: `items.omdb_checked_at`, table `provider_scores`.
- [x] 1.2 `metadata/mod.rs`: OMDb out of `fetch_details`; `store_details` keeps stored OMDb scores; `omdb_pass()` after the details batches (due titles, 90-day refresh, pause on refusal, resume after it); status counts and `omdb_paused_until`. Saving the key resets `omdb_checked_at`. Verify: `tests/it/metadata.rs`.

## 2. Rotten Tomatoes in more places
- [x] 2.1 `api/items.rs`: `sort=rotten_tomatoes` (with its index groups) and `fresh=true`. Verify: `tests/it/library_sort.rs`.
- [x] 2.2 Web: the sort option and a "Fresh only" toggle on movie and show libraries; `rtCaption` (packages/core) in `PosterTile`'s caption. Verify: vitest, typecheck.

## 3. Titles that aren't here
- [x] 3.1 `GET /api/v1/scores?imdb=` with the 30-day `provider_scores` cache. Verify: integration tests (cache, 400, no key, auth).
- [x] 3.2 Web: TMDB movies carry `imdb_id`; `NotHere` adds the server's scores to its chips. Verify: vitest, typecheck.

## 4. Settings
- [x] 4.1 The OMDb card shows scored / total, the days left at 1,000 a day, and a pause's end. Verify: typecheck, manual check.
