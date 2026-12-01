# Tasks

## 1. Server: which titles are here
- [x] 1.1 Move `lookup`'s query into a helper in `api/search.rs` and add `POST /items/present` (≤ 1000 titles, `Vec<bool>` in order, `400` above). Register it in `api/mod.rs`. Verify with `cargo nextest run -E 'test(/^search::/)'`.
- [x] 1.2 Integration tests in `tests/it/search.rs`: the order is kept, a match by `thetvdb` only, a library without access gives `false`, 1001 titles give `400`, a title with no ids gives `false`. Verify they pass.
- [x] 1.3 Run `pnpm generate:api` and verify `pnpm typecheck` passes.

## 2. Web: batch "here" check
- [x] 2.1 Add `Found.ids` (`thetvdb`, `imdb`), fill it in `parseSchedule`, and switch `hereOn` to one `POST /items/present` per server in chunks of 1000. Verify `tests/discover.test.ts` passes and Discover badges still show (`discover.mjs`, Chrome).

## 3. Web: Calendar page
- [x] 3.1 `lib/calendar.ts`: a `Release` type, `parseScheduleDay` (episode code, "+ N more"), TMDB movie release parsing, `weekReleases`, and the filters (here only, 40 per day, genre, network). Verify with unit tests in `tests/calendar.test.ts`.
- [x] 3.2 `pages/calendar.tsx` with the route and a "Calendar" nav item:
  - week navigation; Movies/Shows/Both; genre and network selects; the Only my libraries toggle (URL plus `localStorage`);
  - days with `DiscoverTile` and subtitles; the empty state with "Show everything"; the no-TMDB-key note.
  Verify `tests/routes.test.ts` passes and the page works with the keyboard alone.
- [x] 3.3 e2e `apps/web/tests/e2e/calendar.mjs`: open Calendar, switch the toggle, go to next week, use Back, open a tile and see Request to add. Verify with `BROWSERS=chrome`.

## 4. Web: Home row
- [x] 4.1 Add a `coming` flag to `HomeSections` (default on; `parseSections` and the HomeSettings switch), and a "Coming this week" row in `pages/index.tsx` after New episodes for you, with Show all linking to `/calendar`. Verify `tests/home.test.ts` (updated defaults) and `home.mjs` (Chrome) pass.

## 5. Checks
- [ ] 5.1 Run the full pre-commit checks (`cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo nextest run`, `pnpm typecheck && pnpm test`) and `/impeccable audit` on Calendar. Verify everything passes.
