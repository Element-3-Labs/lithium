# Steady cover transitions

## Why
The full-screen player's change of song was unreliable. Each song drew the whole player again, pictures included, as the slide began; a song whose details were still loading (Previous, a jump, skipping fast) took the player away until they came; and the cover slid in whether or not its picture had loaded.

## What Changes
- Web and every app built on it: one full-screen player stays for all songs, the loading ones included.
- The covers and the blurred background start together, once the new pictures are decoded (800 ms at most). The covers either side in the queue, and their blurred versions, load ahead and keep their elements.
- The blurred background uses a 48 px picture (96 px on a Retina screen; it was 96 and 192), drawn and blurred at an eighth of its size.
- Apple TV (which already kept one player): the new cover waits until it has loaded.

## Impact
- Specs: web-ui, tv-apps
- Code: `NowPlaying.tsx`, `useCoverChange.ts`, `QueuePlayer.tsx`, `MediaPlayer.tsx`, `styles.css`; Apple TV `NowPlaying.tsx`, `AuthImage.tsx`
