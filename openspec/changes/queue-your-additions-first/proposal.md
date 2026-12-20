## Why

When a person plays a track, the queue goes on with the rest of the album, artist, playlist or radio by itself. "Add to queue" put a track at the very end, after all of those, so it could play an hour later. The person wants what they add to play first, after their other additions, as in Spotify.

## What Changes

- **Add to queue** puts a track after the person's other additions (Play next, Add to queue), before the tracks the queue goes on with by itself. Nothing goes at the very end any more. **Play next** is unchanged: right after the track playing.
- The queue panel (web and Apple TV) shows the person's additions under **Next in queue**, then the rest under **Then, from <album / artist / radio>** (**Next, from …** when nothing was added).
- A "sounds like" path, and a radio's refills, still go at the end: they are the queue's own tracks.

## Impact

- `packages/core/src/queue.ts`: entries mark the person's additions (`queued`); `addQueued`, `queueSections`, `queueHeadings`.
- Web `lib/queue.ts`, `lib/sonic.ts`, `components/QueuePanel.tsx`; Apple TV `lib/queue.ts`, `lib/sonic.ts`, `components/music/QueueSheet.tsx`.
- Website: the catalog, the music page and the music docs.
- e2e: `apps/web/tests/e2e/queue.mjs`.
