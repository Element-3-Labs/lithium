## 1. Apps

- [x] 1.1 Web `QueuePanel.tsx`: the Crossfade button and popover (reusing `CrossfadeSettings` and `VideoCrossfadeSettings`), only the crossfades the device can do
- [x] 1.2 Apple TV `QueueSheet.tsx`: the videos' crossfade picker (`CROSSFADE_LENGTHS` shared in `lib/crossfade.ts`)

## 2. Checks

- [x] 2.1 e2e `apps/web/tests/e2e/queue.mjs`: sets the songs' crossfade from the queue with the keyboard and sees it in Settings → Playback; a TV shell offering no Between videos is a unit test (`tests/queueCrossfade.test.tsx`: a TV shell signs in its own way); `video-crossfade` and `instant-music` still pass
- [x] 2.2 Website: the music and streaming pages, the catalog entries
