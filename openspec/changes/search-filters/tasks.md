## 1. Server

- [x] 1.1 `GET /api/v1/search`: `kind`, `year_from`, `year_to` (400 when the bounds are the wrong way round); a track's album and artist names in its item if missing. Verify: integration tests for kinds, albums and tracks by kind, years, the 400, visibility.
- [x] 1.2 Regenerate the API client. Verify: `pnpm typecheck`.

## 2. Shared and web

- [x] 2.1 `packages/core/src/searchFilters.ts` (kinds, decades, address) and `discover/watch.ts` (region platforms, a title's platforms). Verify: vitest.
- [x] 2.2 Year and platform narrowing (`foundInYears`, `onPlatform`), applied before `searchSections`. Verify: vitest.
- [x] 2.3 Web Search page: kind pills, Year and Platform selects, Albums and Songs rows, Music sections, JustWatch credit, address. Verify: e2e `search-filters.mjs`; `/impeccable audit`.

## 3. Apple TV

- [ ] 3.1 The same filters and rows on Apple TV's Search. Verify: unit tests; simulator screenshots.

## 4. Website and e2e

- [x] 4.1 Catalog entry and the navigation page's point. Verify: site tests.
- [x] 4.2 `apps/web/tests/e2e/search-filters.mjs` (TMDB stubbed), and `search-people.mjs` updated for albums and songs. Verify: `node tests/e2e/run.mjs search-filters search-people` passes.
