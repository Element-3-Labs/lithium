# Tasks

## 1. Apple TV

- [x] 1.1 `targets/top-shelf/ContentProvider.swift`: reads `shelf.json` and the posters from the app group, gives a sectioned "Recently added" row (posters, open and play links), or nothing.
- [x] 1.2 `plugins/withTopShelf.js`: at prebuild, adds the extension target (tvOS 16.4, `.topshelf` ID, the app group) and embeds it; the app group on the app too.
- [x] 1.3 `modules/top-shelf`: `save(items)` downloads the posters with their headers, writes `shelf.json`, removes old posters, calls `topShelfContentDidChange()`.
- [x] 1.4 `lib/topShelf.ts` (`shelfItems`, unit-tested) and `lib/useTopShelf.ts` in the shell: `/home?sections=recent&recent_kinds=movie,show` on every server in use, merged; at launch, on servers changing, on going to the background.
- [ ] 1.5 Check in the tvOS simulator: the app saves `shelf.json` and the posters in the app group, and a shelf link opens its page (done); the Home Screen drawing the row needs a remote (by hand).

## 2. Website

- [x] 2.1 Catalog entry "Top Shelf on Apple TV" and a point on the apps page.

## 3. Tests

- [x] 3.1 `src/lib/topShelf.test.ts`.
- [ ] 3.2 E2E: the Top Shelf is drawn by tvOS's Home Screen, which `apps/web/tests/e2e/appletv.mjs` (Appium, in the app) can't reach; checked by hand in the simulator (1.5).
