# Tasks

- [x] 1.1 Server: columns, triggers and backfill (migration 0122); hash made in the pictures pass and on first serving; `h` in poster and backdrop URLs. Verify: `cargo nextest run -E 'test(/thumbhash|pictures/)'`
- [x] 2.1 `packages/core`: read the hash from a picture's URL. Verify: `pnpm --filter @lithium/core exec vitest run tests/thumbhash.test.ts`
- [x] 2.2 Web and its shells: `ServerImg` and the page backdrop. Verify: `pnpm --filter web exec vitest run tests/lazyImage.test.tsx`
- [x] 2.3 Apple TV: `AuthImage` and the Top Shelf (asks without the hash). Verify: seen in the simulator, pictures held back
- [x] 3.1 e2e: `apps/web/tests/e2e/thumbhash.mjs`; `library.mjs` and `home.mjs` still pass
- [x] 4.1 Website: catalog entry, library page, "built on"
