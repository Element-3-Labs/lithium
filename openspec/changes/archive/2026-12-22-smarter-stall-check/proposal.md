## Why
An Apple TV showed "Reconnecting…" for about 2 s mid-film, with the server fine (Claudy's log, 21:07): about 97 s was loaded ahead, the player paused its loading as Apple's players do, and after 20 s the load watch took that for a lost request and opened the stream again, saying "Reconnecting…" while it did.

## What Changes
- The load watch counts loading as stuck only when less than 30 s is loaded ahead.
- "Reconnecting…" shows only once the server hasn't answered for 5 s; any other recovery shows the spinner alone. Web (and the desktop, iPhone and Android apps built from it) and Apple TV.

## Capabilities
### Modified Capabilities
- `playback-state`: when a quiet stream is opened again, and when "Reconnecting…" shows.

## Impact
- `packages/core`: `loadWatch.stuck` takes the playing point (`LOW_AHEAD_S`), `RECONNECT_SHOWN_MS`.
- `apps/web/src/components/MediaPlayer.tsx`, `apps/appletv/src/app/play/[file].tsx`.
