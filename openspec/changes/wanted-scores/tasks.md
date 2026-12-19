## 1. Wanted title page

- [x] 1.1 `pages/server/[key]/wanted/[id].tsx`: TMDB's score from `titleDetail` (the entry's provider reference; a show known only by its TMDB id skips it), merged with `/api/v1/scores` by IMDb id; `ScoreChips` under the title, nothing when empty; movies and shows only.
- [x] 1.2 Apple TV: no wanted title page there, nothing to mirror.

## 2. Website and tests

- [x] 2.1 `apps/site`: "Wanted list" catalog entry, `automation.yaml` and `library.yaml` points.
- [x] 2.2 e2e `apps/web/tests/e2e/grab.mjs`: the stubbed wanted movie shows TMDB, IMDb, Rotten Tomatoes and Metacritic chips; `coverage.ts` lists it under "Wanted list".
