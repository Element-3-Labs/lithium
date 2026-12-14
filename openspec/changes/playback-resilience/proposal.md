## Why
Playback is the heart of Lithium, and it broke under ordinary bad networks: a tunnel or a flaky link ended in "Playback stopped" or a spinner that never left, a pause over a minute killed the session, progress made offline was lost, a slow link stalled forever, and Keep offline didn't work on Android or on Safari before 26. Nothing measured any of it.

## What Changes
- A playback benchmark: e2e scripts that play video (direct and converted), music and kept copies under set network conditions (slow, very slow, flaky, tunnels of 20 and 90 s, device offline, a long pause, a forgotten session, a seek storm), measure stalls, recovery time and saved progress against a pass bar, and keep a history across runs.
- The web player recovers by itself, as often as needed: it retries with backoff, reopens a session that's gone at the same position, resumes the moment the server answers again, and shows an error only after 5 minutes without the server. It loads about 10 minutes ahead (less on phones and TVs).
- Quality lowers itself when the link can't keep up (only on Auto), and steps back up once it holds.
- Music holds the current and next song whole in memory, and a song that can't be played is skipped: the queue never stops.
- Progress is never lost: a failed save is queued and sent as soon as the server answers.
- Keep offline: Android gets the app's own store (native downloads, a local server ExoPlayer and the web view both play), iOS downloads go on in the background, browsers that can't write files don't offer it, and a cold start without the server plays the kept copy at once.
- An app opened in a tunnel opens at once, still signed in, and plays its kept titles; progress made meanwhile reaches the server seconds after it answers again.
- Apple TV: a 10-minute buffer, automatic recovery, a keep-alive while paused, progress queued while the server is away. No Keep offline there.
- Server: a finished conversion is kept 10 minutes idle (a running one still 60 s); a 1 Mb/s quality.

## Capabilities
### New Capabilities
- none

### Modified Capabilities
- `streaming`: session idle limits; the 1 Mb/s quality.
- `web-ui`: recovery, buffer, auto quality, music that holds, progress that is kept.
- `tv-apps`: Apple TV buffer and recovery.
- `offline`: Keep offline on Android and iOS in the background; browsers without writable files; cold start.

## Impact
`apps/web` (MediaPlayer, nextUp, offline, reachability), `packages/core` (recovery logic), `apps/android` (OfflinePlugin), `apps/ios` (background downloads), `apps/appletv` (player), `crates/lithium-server` (session reaper, quality caps), `apps/web/tests/e2e` (benchmark scripts), CI (benchmark results kept).
