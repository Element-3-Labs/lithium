## Why

A 390 px sweep of every page a phone reaches found the calendar's week wider than the screen, Home's row headers squeezing their titles, switches too small for a finger, and the video player's info card reachable only by hover.

## What Changes

- The calendar's week scrolls inside its strip; the page no longer scrolls sideways on phones.
- Row headers (Home) wrap their filters under the title instead of squeezing it; filter pills keep their label on one line.
- On touch screens a switch takes taps over a 44 px tall area, looking the same.
- Holding the video player's title shows its info card for a few seconds; a tap still opens the title's page.
- "Up next" keeps 16 px from the screen's edges on phones.

## Capabilities

### New Capabilities

### Modified Capabilities
- `web-ui`: touch use on phones.

## Impact

`apps/web`: `pages/calendar.tsx`, `components/Row.tsx`, `components/KindToggles.tsx`, `components/player/Controls.tsx`, `components/MediaPlayer.tsx`, `components/player/UpNext.tsx`, `styles.css`, `tests/e2e/phone-shell.mjs`.
