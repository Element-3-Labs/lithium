## Why

Phase 2 of making the Apple TV app match the web UI's TV mode 1-for-1. After `appletv-foundation` (tokens, shell, effects), Home showed only Continue watching and a row per library, a library page had no toolbar or letter column, and there was no person page. This phase brings the browsing screens to parity.

## What Changes

- The pure logic both apps need moves from `apps/web/src/lib` into `@lithium/core`, with its tests: `titles` (title references, `mergeTitles`, `playChoice`…), `home` (`mergeTop`, `mergeRecent`, `mergeNext`, `mergeAvailable`, `mergeRediscover`, `interleave`, `homeStats`, `watchedBy`), the pure half of `homeSections` (`HOME_KINDS`, `ROW_KINDS`, `PER_ROW`, `parseSections`), `jumpBar` (`marks`, `groupAt`) and the pure half of `librarySort` (`SORTS`, `naturalOrder`, `parseView`, `viewParams`, `viewQuery`). The web imports them from core, with no behaviour change.
- Apple TV Home, in the web's order and with its labels: the stats line and Home settings (rows shown, titles per row, playlists on Home; kept on the device), the server-down notice, Now available (Dismiss), Continue watching, New episodes for you, Top watched and Top listened (kind toggles, viewer avatars), Recently added (kind toggles, "N new episodes"), playlist rows, a row per library in the sidebar's order with "Show all N", and Rediscover. Sections expand with "Show all" into a grid that pages by 40 up to the server's 900.
- Apple TV library page at `libraries/[server]/[id]`: header and count, Play / Shuffle for music and video libraries, the toolbar (Sort, order, Unwatched, Fresh only, Genre, Search), the `minmax(9.5rem, 1fr)` grid with skeletons for pages not loaded yet, and the letter column (`/items/index`).
- Apple TV person page at `people/[server]/[id]`: photo, name, "In N titles on this server", Movies and Shows with each credit's role.
- e2e: `appletv.mjs` walks these flows; `appletv-parity.mjs` adds home (all rows), library (toolbar) and person screens.

## Capabilities

### New Capabilities

### Modified Capabilities
- `tv-apps`: the Apple TV app's Home, library and person pages match the web UI's TV mode.

## Impact

- `@lithium/core` gains `titles`, `home`, `homeSections`, `jumpBar`, `librarySort`; the web's `lib/*.ts` of the same names re-export them and keep their storage halves.
- `apps/appletv`: Home rebuilt; new routes `libraries/[server]/[id]` (replacing `library/[id]`) and `people/[server]/[id]`; new components HomeSettings, KindToggles, ViewerBadges, JumpBar, Switch, Grid.
- No server change.
