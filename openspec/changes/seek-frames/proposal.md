## Why

Scrubbing shows only the time since the seek preview thumbnails went (`remove-scrub-previews`): their long FFmpeg pass over every file, their disk space and their background job cost too much. A frame under the scrubber is still the fastest way to find a scene. Made on demand from the keyframe before the time, one frame costs a fraction of a second and nothing has to be stored.

## What Changes

- **Server.** `GET /api/v1/files/{id}/frame?t=<seconds>` returns the frame at `t` as a 320 px wide JPEG: FFmpeg seeks to the keyframe at or before `t` and decodes only it. Nothing is written on the server; the response carries a private cache header, so the client's HTTP cache is the only cache. Two frames are made at once server-wide; FFmpeg stops when the client drops the request. Files the user may not see, missing files and times with no picture answer 404.
- **Core.** `framePath` snaps a time down to 10 s (`FRAME_STEP`) within the file, so repeats hit the cache; `FRAME_SETTLE_MS` (150 ms) is how long the time must rest before its frame is asked for.
- **Web and Apple TV players.** The scrubber's bubble shows the frame over the time, for the hovered or focused (D-pad) time. The last frame stays while the next loads. No frames for a downloaded copy or audio.
- This brings back "frames made on demand from keyframes", which `remove-scrub-previews` listed as a non-goal; the stored sheets and the background job stay gone.

## Capabilities

### New Capabilities
- `seek-frames`: seek preview frames made on demand.

### Modified Capabilities

## Impact

`crates/lithium-server/src/api/files.rs`, `api/mod.rs`, `tests/it/frames.rs`; `packages/api-client` (regenerated); `packages/core/src/player.ts` (+ test); web `components/player/{Scrubber,Controls}.tsx`, `MediaPlayer.tsx`, `tests/e2e/player.mjs`; Apple TV `components/player/{Scrubber,Controls}.tsx`, `app/play/[file].tsx`.
