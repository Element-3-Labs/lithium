# Proposal

## Why
With a D-pad or the arrow keys, focus that reaches a seek bar or volume slider is stuck there: Left and Right change the value instead of moving on, so the music bar's Queue, Shuffle, Repeat and Close buttons can't be reached (W-x: every control works with a D-pad).

## What Changes
- A slider reached with Tab or the arrows is only focused: all four arrows move focus on.
- OK/Enter, or a click or press on it, starts adjusting it: Left/Right then move its handle, which grows to show the mode.
- OK/Enter again, Back/Escape or Up/Down stop adjusting; Back/Escape there neither closes the player nor goes back a page.

## Capabilities

### New Capabilities
_None._

### Modified Capabilities
- `web-ui`: adds how sliders work with a D-pad.

## Non-goals
- A visible text hint beside each slider (the bigger handle shows the mode; the hint is in the accessible description).
- Changing the player's own seek keys (← / → with nothing focused).

## Impact
`apps/web/src/lib/spatialNav.ts`, `styles.css`, `components/player/Scrubber.tsx`, the volume sliders in `player/Controls.tsx` and `MediaPlayer.tsx`; unit tests in `tests/logic.test.ts`; e2e in `queue.mjs` / `music.mjs` and `player.mjs`.
