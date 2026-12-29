# The queue as a cover in the full-screen player

## Why
The full-screen player shows one song at a time: seeing what comes next, or going to another song, means opening the queue over it.

## What Changes
- The choice at the cover's bottom left has a third entry, "Queue": the queue as a list in the cover's square, the playing song large, sliding to each new song.
- Pressing a song plays it and keeps the ones before it; pressing the playing one pauses. Reordering and removing stay in the queue panel.
- It has no option of its own ("React to the music" stays with the covers and the logo). "Covers" stays the default.

## Capabilities
### Modified Capabilities
- `web-ui`: the full-screen player's animation choice
- `tv-apps`: the same on the Apple TV

## Impact
- `packages/core/src/noCover.ts`; web `player/QueueCover.tsx`, `QueueEntry.tsx` (rows shared with the queue panel), `NowPlaying.tsx`, `RemoteBar.tsx`; Apple TV `music/QueueCover.tsx`, `NowPlaying.tsx`
- A finger on the list scrolls it: the swipes that skip and close don't start there, their buttons stay
- Android TV and Fire TV play music in the native player, which shows no cover: nothing changes there
