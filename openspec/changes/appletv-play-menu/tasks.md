## 1. Core
- [x] 1.1 `playMenu` rows in core, with their test (`packages/core/tests/playMenu.test.ts`); the web's `lib/playMenu.ts` adds its icons

## 2. Apple TV
- [x] 2.1 Title page: Play plays the best copy; its ▾ and a long press open the menu; From the start, Play on… and Watch trailer leave the row
- [x] 2.2 `PlayWithDialog`, and the player starting with its choices
- [x] 2.3 `PlayOn` opened from the menu; disabled menu rows
- [ ] 2.4 Checked on an Apple TV or the simulator (XCUITest can't attach on this Mac: `apps/appletv` e2e waits for a newer Xcode)

## 3. Web
- [x] 3.1 e2e `apps/web/tests/e2e/play-menu.mjs` still passes on core's rows

## 4. Since
- [x] 4.1 One focus stop: the ▾ inside Play (`Button` `trailing`)
- [x] 4.2 Menu rows on one line, the menu as wide as they need
