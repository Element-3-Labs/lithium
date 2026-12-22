## 1. Minimized video

- [x] 1.1 `lib/queue.ts`: `minimize` (closed, keeps playing) and `expand` (open again, same pause state).
- [x] 1.2 `MediaPlayer.tsx`: a `minimized` layout of the video player, keeping the same `<video>` element; its close becomes minimize when `onMinimize` is given; focus goes to the player when it opens again.
- [x] 1.3 `QueuePlayer.tsx`: a closed video renders the minimized player (where videos play in the page); the put-away bar stays for a restored queue and the Android app.
  - Verify: typecheck, unit tests, `/impeccable audit` of the bar.

## 2. Website and e2e

- [x] 2.1 The website's queue text says a closed video keeps playing in the bar.
- [x] 2.2 e2e `apps/web/tests/e2e/minimized-video.mjs`: play two clips, close the first, see it play on in the bar, reopen it from the picture and from the title, see the next clip follow in the small player, close it from the bar.
