## Why
A song or a video playing when a computer goes to sleep went on the moment it woke: nothing pauses it when the lid closes. Waking a laptop in a meeting or at night played music out loud. Headphones reconnecting on waking could also start it.

## What Changes
- When the computer wakes from sleep, every song and video playing in the app (desktop app and browsers) pauses.
- For 10 s after waking, nothing starts on its own (a "play" from reconnecting headphones, the system's Now Playing); a click or a key from the person ends that at once.
- A sleep is seen as the wall clock jumping while the page's monotonic clock stood still (macOS, Linux), or as a tick more than 90 s late (Windows, whose monotonic clock runs on during sleep: shorter sleeps aren't seen there).

## Impact
- `apps/web/src/lib/wake.ts` (new), `apps/web/src/lib/onePlaying.ts`.
- Phones and TVs are unchanged: the iPhone app plays its songs itself, and TVs stop their media when they sleep.
- e2e: `apps/web/tests/e2e/wake-pause.mjs`.
