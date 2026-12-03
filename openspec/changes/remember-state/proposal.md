## Why
A restart kept the play queue but lost where the song was, the page the app was on, the scroll position when going back, and the queue panel. People want those back, and to choose what is kept.

## What Changes
- The song in a restored queue comes back where it was, paused.
- The apps (desktop, TV, Android) reopen on the page they were on.
- Back and Forward return to where each page was scrolled; a new page starts at the top.
- The queue panel comes back open if it was.
- Settings → "Remember on this device": a switch for each (and for the play queue), all on by default, kept per device.

## Impact
- Web only: `lib/remember.ts`, `lib/queue.ts`, `hooks/useScrollMemory.ts`, `MediaPlayer`, `QueuePlayer`, `layouts/Default.tsx`, `main.tsx`, the Settings page. No server change.
