## Why
Closing a video that plays from the queue (a shuffled library of clips, a playlist) pauses it and leaves only a small bar with its poster and Play. The video stops. People want it to keep playing while they browse, and to get back to it with one click.

## What Changes
- Closing a queue video shrinks it into the bar at the bottom: it keeps playing, in a small picture at the bar's left, with its title, play/pause, next, the queue's buttons and close.
- Clicking (or pressing Enter on) the small picture or the title opens the full player again, where the video is, without restarting it.
- When it ends, the queue's next video plays in the same small player.
- The bar's close button stops the video and clears the queue, as before.
- Where a video can't play inside the page (the Android app's native player), and on Apple TV, nothing changes: closing pauses and shows the bar with Play.
- A queue restored after a restart still comes back put away and paused.

## Capabilities
### Modified Capabilities
- `play-queue`: a closed queue video keeps playing in the bar, and reopens from it.

## Impact
- `apps/web/src/components/MediaPlayer.tsx`: a `minimized` layout of the video player (the same video element, so playback goes on), `onMinimize`, `onExpand`.
- `apps/web/src/components/QueuePlayer.tsx`: a closed video renders the minimized player instead of the put-away bar where videos play in the page.
- `apps/web/src/lib/queue.ts`: `minimize` (closed, still playing) and `expand`.
- e2e `apps/web/tests/e2e/minimized-video.mjs`; the website's feature text.
- No server change. Android and Apple TV unchanged (owner's choice).
