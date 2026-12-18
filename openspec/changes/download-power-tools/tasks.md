# Tasks

## 1. Fix problems
- [x] 1.1 Replace and announce endpoints with integration tests (replace grabs the next release; 400 without a wanted entry; announce refused when paused).
- [x] 1.2 Page: Find another release (menu + selection, confirmed), Ask for peers, Copy magnet link, Stalled chip; e2e `downloads-fix.mjs`; website entries.

## 2. Queue and speed
- [x] 2.1 Migration and server: start now, limits, sharing, stop sharing; unit tests for `seed_goal` and caps; integration tests for each endpoint and its validation.
- [x] 2.2 Page: Move to top/bottom, Start now, "Speed and sharing…" dialog, Stop sharing; e2e `downloads-queue.mjs`; website entries.

## 3. Find and organize
- [x] 3.1 Indexer and library filters, Choose a library for several, totals line (`downloadTotals` unit-tested); e2e `downloads-organize.mjs`; website entries.

## 4. Work fast
- [ ] 4.1 Shortcuts (listed in the shortcuts dialog) and remembered view (parse unit-tested); e2e `downloads-keys.mjs`; website entries.
- [ ] 4.2 `/impeccable audit` on the Downloads page; full checks pass.
