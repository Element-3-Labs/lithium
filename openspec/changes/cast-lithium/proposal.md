# Proposal

## Why
People watch on several screens at home: a phone or laptop to browse, a TV to watch. Today a title can only play on the device that chose it. Lithium already runs on every big screen (Apple TV, Android/Google/Fire TV, Samsung, LG, Xbox, the desktop app), so it can let any of them be told what to play. The device in hand then becomes the remote. This is the first of three casting changes (then AirPlay & Chromecast, then DLNA TVs) and the base they plug into: the "Play on…" picker and the remote bar. It serves the client-app and TV goals (PRD §8, G9 LAN, W-x playback).

## What Changes
- **Screens that can be cast to (receivers):**
  - TV apps and the desktop app are receivers by default; a browser tab only when the person turns on "Allow casting to this screen".
  - A receiver announces itself on its live event connection, with the device's name.
  - Every **local** account of the server sees every receiver signed in to a local account (the household). Friends' (remote) accounts see none and can't cast.
- **"Play on…":**
  - A Cast button in the player and on title pages lists the household's screens. Choosing one starts the title there, at the position chosen.
  - The playback runs for the **person who cast**: their progress, watched state, age limit and library access apply.
- **The remote:**
  - While casting, a bar on the sender shows the title and its position. It offers play/pause, seek, audio and subtitle tracks, volume, and Stop. It follows what the screen reports.
  - The screen shows who cast it.
- **Targeted events:** the event socket can deliver an event to chosen device sessions only. Cast commands and state never reach anyone else. All other events keep going to everyone.
- **Apple TV app:** a receiver too (it plays what's cast and reports its state); it doesn't cast itself.

## Capabilities

### New Capabilities
- `casting`: receivers, the household list, play and control commands, state reports, the picker and the remote bar.

### Modified Capabilities
- `server-api`: the real-time event stream can carry targeted events (to given device sessions), and accepts a receiver announcement from the client.

## Non-goals
- AirPlay, Chromecast and DLNA targets (the next two changes).
- Casting between different servers, or to a friend's screens.
- Synchronized playback on several screens at once (watch parties).
- Casting music queues: this change sends one movie, episode or video. Music casting can follow on the same commands.
- Casting from the Apple TV app.

## Impact
- **Server:**
  - `events.rs`: targeted delivery, the socket's session, and the receiver announcement.
  - A new `api/cast.rs`: receivers, play, control, state, and the cast playback grant.
  - `api/stream.rs`: starting a session for the caster's account from a grant.
  - The `playback` progress path, which writes for the caster.
- **Web:**
  - a cast store (`lib/cast.ts`), the Cast button and "Play on…" picker, and a `CastBar` remote;
  - `MediaPlayer` and the title page;
  - a receiver handler that opens the player on `cast.play`;
  - the "Allow casting to this screen" setting.
- **Apple TV:** a receiver in `apps/appletv` using `packages/core`.
- **Tests:** a new `tests/it/cast.rs` module, unit tests, and e2e `cast.mjs` (two browser contexts).
