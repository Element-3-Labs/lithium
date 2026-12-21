# Tasks

## 1. Setting
- [x] 1.1 `videos` in the crossfade setting, web (`lib/crossfade.ts`, `videoCrossfadeFor`, tests) and Apple TV (`lib/crossfade.ts`, tests); synced as before.
- [x] 1.2 Settings → Playback: "Crossfade between videos", web (with "not on this device" where `twoVideos()` is false) and Apple TV.

## 2. Web
- [x] 2.1 `fadeOutVideo` (`lib/fader.ts`): the outgoing element in a layer above the player until it ends; its stream and session go then.
- [x] 2.2 `MediaPlayer` hands a video over at `crossfade` seconds from its (session's) end; `QueuePlayer` gives the overlap between two queued videos (`crossfadeInto`).

## 3. Apple TV
- [x] 3.1 `lib/videoFade.tsx`: the handover layer over every screen; the player screen hands over its last seconds, the next video's sound rises (`fade` param).

## 4. Website
- [x] 4.1 Catalog "Crossfade between videos", a streaming page point.

## 5. Checks
- [x] 5.1 e2e `apps/web/tests/e2e/video-crossfade.mjs`.
- [x] 5.2 Apple TV in the simulator: two queued clips overlap.
- [x] 5.3 `instant-music` and `playback-direct` still pass; `pnpm typecheck && pnpm test`. (Locally, playback-direct's "very slow 1 Mb/s" fails the same way without this change.)
