## Context
Playback lives in `MediaPlayer` (music bar and full-screen video) and the queue's `PreviewBar`. Both already know the title, position, duration, play state and how to toggle, seek and step through the queue.

## Decisions
- **The Media Session API, everywhere.** It drives media keys, headphones and system controls in Chrome, Edge, Firefox, Safari and the Android WebView. A spike in a bare WKWebView on macOS 26 found `navigator.mediaSession`, `MediaMetadata`, `setActionHandler` and `setPositionState` all present, so the Tauri desktop app gets media keys and Now Playing without an `MPRemoteCommandCenter` bridge.
- **One hook, `useMediaSession(now)`**, called by each player with what it plays (or `null`). It sets metadata, handlers, play state and position, re-applied each whole second so the time bar follows. It clears everything only when nothing plays or the setting goes off, never between updates, so the system controls don't flicker.
- **Play and pause are idempotent**: each calls the player's toggle only when the state differs, since the system may send `play` to something already playing.
- **Next and previous are `null` at the queue's ends**, which greys them in the system's controls.
- **Per-device setting** (`localStorage` `lithium-media-keys`, a `createStore` for live updates), like other device choices: media keys belong to the device, not the account.

## Risks / Trade-offs
- With the setting off, a browser may still pause and resume media that is actually playing by its own default on ⏯; Lithium no longer handles it.
- While casting, the local player isn't playing, so the session isn't set: the cast's own controls apply.
- Between two tracks the session is briefly cleared while the next one loads.
- Physical keys can't be pressed by automated tests: handlers are called directly in the browser test; the keys themselves are checked by hand.
