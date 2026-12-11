## Why

On a phone the full-screen music player only half follows the finger: a swipe down or sideways does nothing until it's over, then jumps. Turned sideways, the player stacks its cover above the controls and runs off the screen. And the lyrics open under the controls, below a cover that keeps most of the room.

## What Changes

- Swiping the player down drags it with the finger; let go past a quarter of the screen, or with a flick, and it closes, otherwise it springs back.
- Dragging the cover sideways moves it with the finger and slides the next or previous song's cover in; let go past a quarter of the cover, or with a flick, and that song plays, otherwise the cover snaps back. With no song that way, the cover resists (rubber band).
- A drag picks its axis after a few pixels, so a vertical and a horizontal drag never fight. The drag handles are the top row, the cover and the title; everything else scrolls as before.
- The lyrics take the cover's place while they're open.
- On a phone held sideways (landscape, at most 32rem tall), the cover sits on the left at the height of the screen and the names and controls on the right, clear of the safe areas.
- Under reduced motion, nothing slides into place after a release; the drags themselves still follow the finger.

## Capabilities

### New Capabilities

### Modified Capabilities
- `web-ui`: the full-screen music player's gestures and layout.

## Impact

`apps/web`: `components/player/NowPlaying.tsx`, `hooks/useSwipe.ts` (+ test), `components/player/LyricsPanel.tsx`, `styles.css`, `tests/e2e/now-playing.mjs`, `tests/e2e/now-playing-gestures.mjs` (new), `tests/e2e/run.mjs`, `DESIGN.md`. The Apple TV app is unchanged.
