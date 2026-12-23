## Why
On the Apple TV, near the end of an episode, the player dropped a healthy stream and opened it again, sometimes saying "Reconnecting…" for a second. The server answered every request: the player had stopped loading because it already held the rest of the episode, and the app's loading watch read that as stuck. And the next episode (Up next, the end screen) opened with the controls up, as did Skip intro when the reopened stream settled late.

## What Changes
- The Apple TV player no longer watches what's loaded ahead: it opens a stream again only when the player waits for data (15 s) or fails. The web player keeps its watch, read from the browser's own buffered ranges.
- "Reconnecting…" only once the server has failed to answer for 5 s, so at least two checks in a row; one slow answer shows the spinner alone. Web and Apple TV.
- The next episode, from Up next, the end screen or Skip credits, opens with the controls hidden; a skip keeps them hidden for 15 s while the stream settles (was 5 s). Web and Apple TV.

## Impact
- `apps/appletv/src/app/play/[file].tsx`, `apps/appletv/src/lib/series.ts`, `apps/web/src/components/MediaPlayer.tsx`, `apps/web/src/pages/title/[ref].tsx`, `packages/core/src/player.ts` (`QUIET_MS`).
- e2e: `apps/web/tests/e2e/player.mjs` (the next episode opens with the controls hidden), `skip-intro.mjs`, `playback-stuck.mjs`, `playback-offline.mjs`.
