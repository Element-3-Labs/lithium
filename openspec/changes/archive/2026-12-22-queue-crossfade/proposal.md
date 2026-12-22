## Why

The song and video crossfades can only be changed in Settings → Playback, away from what's playing. While listening or watching, the queue is where a person looks.

## What Changes

- The queue panel gets a Crossfade button in its toolbar, its icon and the length that applies to what's playing ("6 s", "Off"). It opens a popover with Between songs (the length and "Not within an album") and Between videos, the same settings as Settings → Playback, kept in step and synced.
- Only the crossfades the device can do show: no songs on the iPhone, no videos where one video plays at a time (smart TV shells, iPhone); no button when neither.
- Apple TV: its queue sheet gets the videos' crossfade picker (its songs don't crossfade).

## Capabilities

### New Capabilities

### Modified Capabilities
- `playback-state`: the crossfades are changed from the queue too.

## Impact

- Web `components/QueuePanel.tsx` (every app built on the web UI); Apple TV `components/music/QueueSheet.tsx`, `lib/crossfade.ts`, its Playback page (the shared picker options).
- e2e `apps/web/tests/e2e/queue.mjs`. Website: the music and streaming pages, the two catalog entries.
