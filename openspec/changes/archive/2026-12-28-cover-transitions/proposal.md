## Why

In the full-screen player, a song change swaps everything at once: the cover, the blurred cover behind it and the album's colours cut to the next ones. Only a finger's swipe shows which way the queue went.

## What Changes

- **The cover follows the direction.** Next: the cover slides 20 px out to the left and fades, the new one slides in from the right and fades in. Previous: the opposite. A song that ends counts as Next; one picked in the queue goes the way it lies. 300 ms.
- **The blurred cover cross-fades**, once the new one has loaded, over 500 ms.
- **The colours ease with it** (background, buttons, timeline) over the same 500 ms.
- The same cover (the next song of an album) stays still. A cover swiped in with a finger isn't slid again. Under reduced motion, everything changes at once, as before.

## Non-goals

- Colours on TVs: the player there keeps the page's colours, as before.

## Capabilities

### New Capabilities

### Modified Capabilities
- `web-ui`: the full-screen player's transitions.
- `tv-apps`: the same on Apple TV.

## Impact

- `packages/core` (`Queue.back`, `jumpTo`), `NowPlaying.tsx`, `styles.css` (web, desktop, iPhone, Android, TVs), Apple TV's `NowPlaying.tsx`. No server change.
