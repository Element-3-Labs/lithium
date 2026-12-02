## 1. Media keys
- [x] 1.1 `lib/mediaSession.ts`: handlers, position state, apply/clear, `useMediaSession`, and the per-device `mediaKeys` setting
- [x] 1.2 Wired into `MediaPlayer` (bar and full screen) and the queue's `PreviewBar`
- [x] 1.3 Settings switch "Control playback with media keys", on by default
- [x] 1.4 Spike: WKWebView (macOS desktop app) exposes the Media Session API, so no native bridge
- [x] 1.5 Tests: vitest with a fake session (handlers, greyed next/previous, seek, clamped position, clearing); `queue.mjs` calls pause, play and next through the registered handlers in Chrome, then turns the setting off and checks they're cleared
