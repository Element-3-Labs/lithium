## 1. Shared code

- [x] 1.1 `titles`, `home`, the pure half of `homeSections`, `jumpBar` and the pure half of `librarySort` moved to `@lithium/core` with their tests; the web imports them

## 2. Home

- [x] 2.1 Stats line, Home settings (rows, titles per row, playlists on Home; on the device), server-down notice
- [x] 2.2 Now available (Dismiss), Continue watching, New episodes for you, Top watched / Top listened (kind toggles, viewer avatars), Recently added, playlist rows, library rows, Rediscover
- [x] 2.3 "Show all" grids paging by 40 up to 900

## 3. Library and person

- [x] 3.1 `libraries/[server]/[id]`: header, count, Play / Shuffle, toolbar, grid with page skeletons, letter column
- [x] 3.2 `people/[server]/[id]`: the filmography

## 4. Checks

- [x] 4.1 `pnpm typecheck && pnpm test`, appletv typecheck
- [x] 4.2 tvOS simulator build; `apps/web/tests/e2e/appletv.mjs` (home rows, Home settings hides a row, Show all, library sort / filter / letter jump, a person page) passes
- [x] 4.3 `apps/web/tests/e2e/appletv-parity.mjs`: home, library (toolbar) and person side by side; differences fixed or listed below

## Remaining differences

Read from `parity-home.png`, `parity-home-end.png`, `parity-library.png`, `parity-person.png` and `parity-title.png` (web left, Apple TV right). Home's rows, their titles, kind toggles, captions and tiles, the library header, toolbar, grid and letter column, and the person page match to a point or two. What differs:

- **No setup checklist on Home.** The web shows "Setup · N of 9" to the server's owner; it is server administration, which TV apps don't offer.
- **No "Coming this week" row yet.** Its releases come from TMDB, TVmaze and ListenBrainz through the Calendar's client-side code (with a presence check per title); that stack moves to `@lithium/core` with the Calendar in `appletv-explore`. Home settings already lists the row, as on the web.
- **Home settings are kept on the device, not synced.** The web syncs them as the person's (`lib/userSync.ts`); the TV joins the sync with the settings phase.
- **The server-down notice has no owner message.** The web reads it from its reachability store; the TV shows the name, "Its titles are dimmed until it’s back." and Try again.
- **Play / Shuffle (music and video libraries, playlist rows) open a "Play queue" stub,** and the library's ⋯ menu (queue actions) is left out: the queue comes with music playback (`appletv-music`).
- **No streaming-library languages or "Not available" toggle** on a library (server administration), and no live reload on scans: a library reloads when opened.
- **The search field is tvOS's own** (a pill that opens the system keyboard), without the web's magnifier icon inside.
- **A person page is reached by link only** until the title page's Cast & crew comes (`appletv-titles`); the e2e opens it with `lithium://people/…`. Opened that way the TV shows Back, the web (opened by address) doesn't.
- **The expanded "Show all" grids** (40 a page, up to 900) aren't exercised by the e2e: the fixture has fewer titles per section than the smallest "Titles per row" (10), so no section offers "Show all".
- **The title page** is still phase 1's (scores, Monitored, Favorite, Later, ⋯, Cast & crew come with `appletv-titles`).
- **Focus is drawn on the TV** (the remote's first tile), and its featured tile tints the TV page; the web is driven with the mouse.
