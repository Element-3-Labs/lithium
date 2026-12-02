# Proposal

## Why
Changing song takes seconds:
- the server starts a song's playback slowly (it touches the NAS share for a song's subtitles and existence);
- the song's first bytes then come over the share.

Music should change at once, and people want songs to blend into each other, like a radio (FR-4 streaming; PRD §8.2 music: gapless).

## What Changes
- **The server starts a song faster:** no subtitle lookup for audio, and no existence check when the file is known (a missing file is found when it's read).
- **The next song is ready before it's needed:** its session is started and its opening buffered while the current one plays, so Next and the end of a song switch at once (gapless).
- **Crossfade, per device:** Settings → Playback, 0–12 s (off by default). "Not within an album" keeps an album's songs gapless. Skipping by hand cuts at once.

## Capabilities

### New Capabilities
- `instant-music`: prepared next songs, gapless changes, and crossfade.

### Modified Capabilities
- None.

## Non-goals
- Crossfade for videos.
- Fading on pause.
- Fading on skip.
