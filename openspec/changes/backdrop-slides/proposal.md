## Why

From one song to the next, the cover slides the way the queue goes, but the blurred cover behind it only cross-fades: the two don't move together.

## What Changes

- The blurred cover behind slides the same way as the cover, by 100 px, while it cross-fades (500 ms, the cover's curve). After a swipe too, where the cover itself isn't slid again.
- It is drawn wider than the window by the slide and the reach of its blur, so no edge ever shows, on a phone as on a wide window.
- Reduced motion still changes everything at once.

## Capabilities

### New Capabilities

### Modified Capabilities
- `web-ui`: the full-screen player's transitions.
- `tv-apps`: the same on Apple TV.

## Impact

- `NowPlaying.tsx` and `styles.css` (web, desktop, phones, TVs), Apple TV's `NowPlaying.tsx`. No server change.
