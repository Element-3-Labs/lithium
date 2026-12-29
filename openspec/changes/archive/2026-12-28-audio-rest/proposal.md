## Why
In the Mac app, music could turn silent until the app was restarted: songs played, the time moved, nothing was heard. macOS freezes the page of a window that is hidden and silent for a few minutes. A Web Audio context still running at that moment loses WebKit's link to the speakers for good: 10 s of freeze is enough, the context goes on saying `running`, and neither `resume()` nor suspending and resuming it brings the sound back. Songs go through Web Audio with the equalizer, volume leveling or "React to the music", and the context never stopped.

## What Changes
- The music's audio context sleeps 5 s after the last song or video stops, and wakes when one starts.
- The navigation tick's context sleeps 30 s after the last tick: one context left running is enough to silence the others.

## Impact
- `apps/web/src/lib/equalizer.ts`, `apps/web/src/lib/navSound.ts` (web and every app built on it; the Apple TV app has no Web Audio).
- e2e: `apps/web/tests/e2e/now-playing-membrane.mjs`.
