# Design

## Context
- **Measured on Claudy:** `POST /files/{id}/playback` takes 2–5 s (`start_file` checks the share and lists the folder for subtitles), and the first bytes of `/file` take 1–2 s over SMB.
- **The music bar** is `MediaPlayer` (docked, one `<audio>`). `QueuePlayer` mounts a new one per entry and advances on `ended`.

## Goals / Non-Goals
**Goals:** instant Next and end-of-song changes; gapless within albums; crossfade per device.

**Non-Goals:** videos; fades on pause or skip.

## Decisions
- **Server:** audio-only files skip `subtitles::external`. When `file.probe` is cached, the `shares.exists` check is skipped, and serving `/file` asks for a scan when the file is gone.
- **Preloader (`lib/nextUp.ts`):** one slot (entry key → session + `HTMLAudioElement`, `preload="auto"`), filled a few seconds into a song. It's released when the next entry changes or isn't used (element emptied, session DELETEd).
- **The audio element is owned, not rendered:** `MediaPlayer`'s docked `<audio>` is an element appended to a host (`AudioSlot`), with the same handlers attached by `addEventListener`. That lets it take the prepared element, and hand the outgoing one to the fader.
- **Crossfade (`lib/crossfade.ts`):** `{ seconds, albums }` on the device. `crossfadeFor(current, next, settings)` is pure and tested. With N > 0, the queue advances when remaining ≤ N; `lib/fader.ts` lowers the outgoing element's volume over the remaining time (equal-power), then pauses it, reports its progress and DELETEs its session. The new song rises from 0 over N.

## Risks / Trade-offs
- **Unused sessions:** the prepared song's session is released when not used, and the server reaps idle sessions after 60 s anyway.
- **Mobile browsers:** they may not buffer a second element (data saver). Then the change works as today.
