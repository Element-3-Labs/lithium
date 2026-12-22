## 1. Apps
- [x] 1.1 `tmdbShow` in `packages/core/src/discover/tmdb.ts`, used by `titleDetail` when TVmaze has no match
- [x] 1.2 `NotHere` (web and Apple TV) says a show without a request can be requested once TVmaze lists it
- [x] 1.3 Unit tests in `packages/core/tests/discover.test.ts`

## 2. Checks
- [x] 2.1 e2e: `apps/web/tests/e2e/discover.mjs` step "a show TVmaze doesn't list yet opens from TMDB"
