# Tasks

## 1. Shared
- [x] 1.1 `packages/core/src/discover/rows.ts`: `minRating` in the row options, TMDB's `vote_average.gte`/`vote_count.gte`, the others filtered by rating; `MIN_RATINGS`, `parseMinRating`; tests.

## 2. Apps
- [x] 2.1 Web: `lib/discover/minRating.ts` (local storage), the pills on `pages/discover.tsx`, `pages/discover/[row].tsx`.
- [x] 2.2 Apple TV: `lib/minRating.ts` (the TV's storage, loaded in `_layout.tsx`), the pills on `discover/index.tsx`, `discover/[row].tsx`.

## 3. Website
- [x] 3.1 The catalog's Discover entry and `content/features/discover.yaml`.

## 4. Checks
- [x] 4.1 e2e `apps/web/tests/e2e/discover.mjs`: 8+ keeps rows and a row's page to titles rated 8 or more, and stays after a reload.
- [x] 4.2 `pnpm typecheck && pnpm test`.
