## Context
The web player used hls.js on its defaults and one-shot recovery flags; the server reaps sessions idle for 60 s; Keep offline used OPFS everywhere but the desktop and iOS apps.

## Decisions
- **One recovery path** (`recover()` in `MediaPlayer.tsx`, decisions in `packages/core/src/recovery.ts`, shared with the Apple TV): a song held in memory needs nothing; else the kept copy; else, while the buffer plays, wait; check the server (5 s), check the session (HEAD), restart hls.js loading if alive, else reopen at the position. Retries back off 1, 2, 4… 30 s; give up after 5 minutes without the server. A decode error (not a network one) is the only path to "convert instead".
- **Buffer**: hls.js `maxBufferLength` 600 s, capped at 150 MB on phones and TVs, 600 MB elsewhere. Direct play uses `preload="auto"`; how far a browser reads a progressive file ahead is its own choice.
- **Auto quality**: 2 stalls within 30 s, or one over 4 s, with the server reachable, reopen at the best preset with ×1.3 room under the measured speed; after 2 minutes of steady play, one step up if ×1.5 fits. A quality chosen by hand is never changed.
- **Keep-alive**: a HEAD on the session every 20 s while paused; the server also keeps a finished conversion 10 minutes, since its files cost nothing to keep.
- **Android store**: Capacitor's local file URLs ignore ranges, so the plugin serves the files from a loopback server with a per-run secret path; ExoPlayer and the web view both play from it.
- **iOS store**: a background URLSession (download tasks, resume data on failure) owned by a singleton made at launch, so a relaunch in the background finds its tasks.

## Risks / Trade-offs
- Holding songs in memory costs up to 5 × 50 MB; songs above 50 MB stream as before.
- Converted songs aren't prepared ahead (shortcut noted in code).
- Smart TVs, a real iPhone in the background and Android hardware can't be checked here: listed for a device check.
