## Why
The players already show "Skip intro" and "Skip credits" when they know where those are, but nothing told them: the server had no markers. Plex (Plex Pass) and Jellyfin (a plugin) find intros and credits on their own.

## What Changes
- A background job, "Finding intros and credits", looks at every episode and movie file once, a season at a time, waiting while anything plays (like the other analysis jobs). It wakes after each library scan.
- A chapter named like an intro ("Intro", "Opening", "OP"…) or the credits ("Credits", "End Credits", "Ending", "ED"…) gives that marker directly (movies too).
- Otherwise the episodes of a season are compared by sound: FFmpeg decodes the first 10 minutes and the last 5 of each (at most 40% of a short file each) to mono 5.5 kHz; a fingerprint every 93 ms records how energy moves between 16 bands from 300 Hz to 2 kHz; the longest stretch (15 s or more) two episodes share is the intro (at most 150 s) or the credits. Near silence is never a match; four grid phases are compared so files cut differently still line up. The nearest episodes are compared first, as an intro can change during a season.
- Each file keeps its intro start and end and its credits start. `POST /files/{id}/playback` returns them as `markers`.
- Web and Apple TV players: "Skip intro" inside the intro jumps to its end; "Skip credits" (or "Up next", which now appears when the credits start) in the credits.
- Fades to black are not used yet (shortcut): chapters and shared sound cover shows; a movie's credits come from its chapters only.

## Impact
- Server: `migrations/0095_markers.sql`; `markers.rs` (the job, fingerprints, matching, chapters); `analysis.rs` (wakes it); `api/stream.rs` (`markers` in the session). Tests: unit tests in `markers.rs`, `tests/it/markers.rs`.
- Web: `components/MediaPlayer.tsx`; core: `PlayerMarkers` allows null. Apple TV: `app/play/[file].tsx`.
- e2e: `apps/web/tests/e2e/skip-intro.mjs` (its episodes made by the runner).
- Website: the catalog's Watching section and the streaming feature page.
