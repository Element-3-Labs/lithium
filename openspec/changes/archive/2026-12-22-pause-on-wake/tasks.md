## 1. Pause on wake
- [x] 1.1 `lib/wake.ts`: a sleep from the two clocks (`slept`), the quiet window, cleared by a click or a key; unit test `tests/wake.test.ts`.
- [x] 1.2 `lib/onePlaying.ts`: everything pauses on waking; a start in the quiet window is paused again.

## 2. Checks
- [x] 2.1 e2e `apps/web/tests/e2e/wake-pause.mjs` (registered in `run.mjs`): a song and a film pause on a faked sleep, a play from outside starts nothing, Play from the person plays.
- [x] 2.2 `pnpm typecheck && pnpm test`.
