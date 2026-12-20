## Why

An old video that the server converts (an AVI with Xvid video and MP3 audio, common in personal libraries) never played in Chrome or the desktop app: the player showed "Reconnecting…" and started over and over. The browser says it plays MP3, which is true of MP3 files, so the server copied the MP3 audio into the HLS stream's MP4 segments, which Chrome can't play. Shuffling a library of such videos looked like "after skipping a few, nothing loads any more".

## What Changes

- When a file is converted to HLS, MP3 audio is never copied: it is converted like any audio the client can't play (FLAC when the client plays FLAC, else AAC). Plain MP3 files, and progressive streams, are unchanged.

## Impact

- `crates/lithium-server/src/playback/decide.rs`: MP3 left out of the copyable audio codecs when converting to HLS.
- Every app benefits (the decision is the server's); nothing changes in the apps.
- e2e: `apps/web/tests/e2e/video-skip.mjs`.
