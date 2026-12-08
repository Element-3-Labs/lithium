## 1. Shared code

- [x] 1.1 ListenBrainz, Discover's rows and search, and the calendar's week move to `@lithium/core/src/discover/` with their tests. `libraryArtists` takes each app's page reader. The day labels are shared. The web re-exports them.
- [x] 1.2 `searchSections`, tile presence (`betterPresence`, `presenceQuery`, `requestKey`, `tileStatus`), the "For you" seeds (`seedsOf`, `watchedOn`), and `ruleChips`/`SMART_SORTS` move to core with tests.

## 2. Apple TV

- [x] 2.1 Provider titles:
  - `DiscoverTile` and `CalendarEntry` with the web's pills;
  - menu: Open, Request to add, Add to a streaming library;
  - `useTileStatus` (`/items/presence`, the person's requests);
  - `featureTitle` (the library's copy, else the provider's artwork and `/artwork/palette`);
  - the title page acts on `?do=request|stream`;
  - an artist's albums not here use these tiles.
- [x] 2.2 Search: the tvOS field first, "In your libraries" with Load more, "More titles", the web's messages
- [x] 2.3 Discover: kinds, genres, provider rows (For you without what's here), "Show all" row pages, the providers' search with Load more, the needs-key notice
- [x] 2.4 Calendar:
  - the week strip, today ringed and focused;
  - Previous week, This week and Next week;
  - kinds, Genre and Network, "Only my libraries" (kept on the device; forced for kids);
  - "Show everything".
- [x] 2.5 Requests: kinds, search, candidates, the request dialog, "What you asked for" (Open, Withdraw; focus on arrival); no admin actions
- [x] 2.6 Playlists:
  - the grid: tabs, "Find a playlist", "N new", the cover menu, "New playlist" with what it takes;
  - the playlist page: header, Play, Shuffle and ⋯ (Add to queue, Show on Home, Pin, Leave, Delete);
  - entry rows: "Play from here", the row menu with Move up/down and Remove;
  - marked seen when opened;
  - the sidebar follows the changes.
- [x] 2.7 Home: "Coming this week" after "New episodes for you", with its kinds, "Show all" and skeletons. Home's playlist Play plays its videos.

## 3. Checks

- [x] 3.1 `pnpm typecheck && pnpm test`
- [x] 3.2 tvOS simulator build, installed and launched
- [ ] 3.3 `apps/web/tests/e2e/appletv.mjs` passes with the new flows: search finds a fixture title; Discover, the Calendar and Requests open with the focus on content; a playlist made for the run opens and plays its movie. Not run: XCUITest can't attach until Xcode's first-launch packages are installed (`xcodebuild -checkFirstLaunchStatus` = 69), which needs an admin. The script parses (`node --check`).
- [ ] 3.4 `apps/web/tests/e2e/appletv-parity.mjs` adds search, discover, calendar, requests, playlists and playlist side by side. Not run, for the same reason. The script parses.

## Remaining differences

Deliberate, or until a later phase:

- Play queue:
  - Music from a playlist (Play, Shuffle, Play from here, Play next, Add to queue) opens the play queue's page until music playback (appletv-music).
  - A video plays alone in the player; the web's queue would go on to the next entry.
- Playlist editing:
  - Share…, Edit details… and Edit rules… stay in Lithium on other devices: their forms have many fields.
  - New playlists from the TV are lists, not smart playlists.
  - Entries are reordered with Move up/Move down from the row's menu, with no dragging and no Alt+arrow keys.
- Calendar:
  - The week changes with Previous week and Next week. The remote doesn't run past Sunday into next week, as the web's arrow keys do.
  - The strip starts on today's column.
- Requests and Search:
  - The TV knows one server, so there is no server choice.
  - Search's "Not searched: … didn't answer" becomes the whole-search error.
  - Requests reload when the page comes back in front, not on the server's live events.
- Selecting "Request to add" or "Add to …" on a tile opens the title's page, which acts on it, as the web's tile does.
