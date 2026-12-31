# Vinyl in the full-screen player

## Why
The owner wants a simple animation for people who like records: the cover on a vinyl which turns as the music plays.

## What Changes
- A new choice in the full-screen player, "Vinyl": the cover is the round label of a record, with its hole, and the record's grooves fill the screen behind the player. Both turn while the music plays.
- A tonearm goes from the outer grooves to the label as the song plays, and back for the next one. "Tonearm", on by default, takes it away. There is no "React to the music" there.
- The light on the grooves is the album's colour.
- On the web and in every app made from it, and drawn natively on the Apple TV.

## Capabilities
### Modified Capabilities
- `web-ui`: the vinyl
- `tv-apps`: the same on the Apple TV

## Impact
- `packages/core/src/vinyl.ts`, `noCover.ts`; web `player/Vinyl.tsx`, `NowPlaying.tsx`, `NoCover.tsx`, `lib/tonearm.ts`, `styles.css`; Apple TV `music/Vinyl.tsx`, `NowPlaying.tsx`, `NoCover.tsx`, `lib/tonearm.ts`
- No new dependency, no server work, and no graphics card needed
- Android TV and Fire TV play music in the native player, which shows no cover: nothing changes there
