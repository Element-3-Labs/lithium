## Why
Holding Up opens the full-screen music player from the keyboard or a remote, but leaving it takes Back or Escape. Holding Down is the natural way back.

## What Changes
- In the web UI (browsers, desktop, Android TV and other web-view TVs), holding Down while the full-screen music player is open closes it. A short Down still moves focus.
- The held key's repeats go nowhere once it has closed.
- The Apple TV app does the same with the Siri Remote.

## Impact
- `apps/web/src/components/player/NowPlaying.tsx`, `apps/web/src/lib/longPress.ts`.
- e2e: `apps/web/tests/e2e/now-playing.mjs`.
- The Apple TV app does the same: holding Down on the Siri Remote closes its full player (`apps/appletv/src/components/music/MusicPlayer.tsx`).
