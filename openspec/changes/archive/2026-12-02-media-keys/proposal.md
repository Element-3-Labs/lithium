## Why
Keyboard media keys (⏯ ⏭ ⏮), headphone buttons and the system's own media controls (macOS Now Playing, the Windows overlay, Android's notification) do nothing for Lithium: a person reaches for the window to pause. Some people want those keys left to another app (Spotify), so it must be possible to turn this off.

## What Changes
- While something plays here (music bar, full-screen video, queue preview), Lithium registers with the system through the Media Session API: title, artist or show line and artwork for Now Playing; play, pause, seek (to a time, ±10 s), next and previous (only when the queue has one; otherwise greyed), and stop; the play state and time bar.
- A Settings → "Control playback with media keys" switch, on by default, stored per device. Off, Lithium registers nothing, so the keys go to other apps.
- The desktop app needs no native code: its macOS web view (WKWebView) supports the Media Session API.

## Capabilities
### Modified Capabilities
- `play-queue`: system media keys and controls, and their per-device setting.

## Impact
Web `lib/mediaSession.ts` (new), `components/MediaPlayer.tsx`, `components/QueuePlayer.tsx`, `pages/settings/index.tsx`; tests `tests/mediaSession.test.ts`, `tests/e2e/queue.mjs`. No server or desktop changes.
