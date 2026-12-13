## Why
Subtitles are often found by title, not by the exact file, so a downloaded subtitle is regularly made for another release: early or late by a second or more, or drifting because the other release runs at another frame rate. Today nothing lets a viewer fix that, and every viewer meets the same offset again.

## What Changes
- A subtitle track (downloaded, next to the video, or inside it) can carry a timing: an offset, and a speed for a release at another frame rate. It is stored once per file and track, shared by everyone on the server, and applied wherever the server serves the subtitle, so every app gets it.
- **Sync to the voices**: the server matches a track's cues to where people speak in the film's audio and sets the timing. It runs when a subtitle file that isn't synced yet is chosen in the player, which says so at its top right, and again on request. It reads only two short parts of the audio.
- The player's settings get **Subtitle timing**: −0.1 s / +0.1 s, the value and where it comes from, Sync to voices, Reset. Web (and every app built on it) and Apple TV.
- A timing set by hand is never replaced by the automatic sync; Sync to voices pressed by hand replaces it.

## Capabilities
### Modified Capabilities
- `subtitles`: subtitle timing (shared per file and track), the sync to voices, and its controls.

## Impact
- Server: a migration (`subtitle_timing`), `subtitles/` (timing, sync), `api/stream.rs` (served subtitles retimed), `api/subtitle_timing.rs` (timing routes), `api/subtitles.rs` (a removed subtitle's timing goes with it), `playback/command.rs` (retiming).
- Web: `components/player/SettingsPanel.tsx`, `components/MediaPlayer.tsx`, `lib/subtitleTiming.ts`; shared `packages/core/src/subtitleTiming.ts`; Apple TV: `components/player/Panels.tsx`, `app/play/[file].tsx`, `lib/subtitleTiming.ts`.
- Android TV's own player gets the stored timing through the served subtitle; it has no timing control of its own (shortcut).
- API client regenerated; e2e `subtitle-timing.mjs`.
