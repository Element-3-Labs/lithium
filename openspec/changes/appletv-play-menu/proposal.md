## Why
The web's Play became a split button that plays the best copy at once, with the other ways to play behind its ▾ (change `play-menu`). The Apple TV kept separate From the start, Play on… and Watch trailer buttons, and played the first copy it found.

## What Changes
- Apple TV: Play plays the best reachable copy at once (core `bestCopy`). A ▾ beside it, or holding select on Play, opens the same menu as the web: From the start; for a show or season, From the first episode and A random episode; each copy when there is a choice or one is a linked server's; Play with…; Play on…; Watch trailer.
- From the start, Play on… and Watch trailer leave the header row.
- "Play with…" chooses the audio track, the subtitles and the quality; the player starts with them (`/play` params `audio`, `subtitle` ('off' for none), `subimage`, `quality`).
- The menu's rows move to core (`playMenu`), shared by the web and the Apple TV; each app adds its icons. A menu row can be disabled.
- No "Play from the server" row: the Apple TV keeps no copies.

## Impact
- Core: `packages/core/src/playMenu.ts` (moved from `apps/web/src/lib/playMenu.ts`, its test with it).
- Apple TV: the title page, `PlayWithDialog`, `PlayOn` (opened from the menu), `ItemMenu` (disabled rows), the player's start params, `lib/playMenu.ts`.
- Web: `lib/playMenu.ts` reads core's rows (no change in behavior).

## Since
- Play is one focus stop (web 5108348f): the ▾ is drawn inside it, and holding select opens the menu.
- Menu rows stay on one line; the menu widens to fit them (web 8e4a170d).
