# Vinyl in the full-screen player

## Why
The owner wants a simple animation for people who like records: the cover on a vinyl which turns as the music plays.

## What Changes
- A new choice in the full-screen player, "Vinyl": the cover is the round label of a record, with its hole and the turntable's metal pin, and the record's grooves fill the screen behind the player. Both turn while the music plays.
- The record looks like a photographed one: uneven gaps between tracks, streaked reflections of a lamp which stays still, and wear and dust which turn under it. The pin is ray traced steel. There is no option. (A tonearm was tried, and removed at the owner's request.)
- The light on the grooves has a hint of the album's colour.
- On the web and in every app made from it, and drawn natively on the Apple TV.

## Capabilities
### Modified Capabilities
- `web-ui`: the vinyl
- `tv-apps`: the same on the Apple TV

## Impact
- `packages/core/src/vinyl.ts`, `noCover.ts`; web `player/Vinyl.tsx`, `NowPlaying.tsx`, `NoCover.tsx`, `styles.css`; Apple TV `music/Vinyl.tsx`, `NowPlaying.tsx`, `NoCover.tsx`
- No new dependency, no server work, and no graphics card needed
- Android TV and Fire TV play music in the native player, which shows no cover: nothing changes there
