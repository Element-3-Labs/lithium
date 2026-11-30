# Tasks

## 1. Player

- [x] 1.1 `lib/playerKeys.ts` and `lib/playerTime.ts` with unit tests. Verify: `pnpm --filter web test`.
- [x] 1.2 Split the player into `components/player/*`: control bar, scrubber (loaded range, hover time), settings panel, pause screen, stream info, volume (remembered), shortcuts. Verify: typecheck; Playwright in Chrome and WebKit.
- [x] 1.3 Episodes drawer, Up next with countdown and autoplay, Skip intro/credits buttons (markers optional); the title page passes the episode context. Verify: Playwright with the short sample episodes.
- [x] 1.4 `tests/e2e/player.mjs`; `smoke.mjs` and `multiserver.mjs` still pass. Verify: all pass.
