# Proposal

## Why

When a file is remuxed or transcoded, the server writes a growing HLS **EVENT** playlist that starts at the requested position. Players treat it like a live broadcast:
- the seek bar only covers what has been converted so far;
- you can't seek ahead, and the timeline starts at the session's start;
- a short stall is all the buffer there is.

Plex and Jellyfin show the whole film from the first second and let you seek anywhere. The server converts on demand behind the scenes. The product owner wants that behaviour (FR-4 streaming, FR-13 client API).

## What Changes

- **Full-length playlist.** For library files, remux and transcode sessions serve a **VOD** playlist. It lists every segment of the whole file up front (`#EXT-X-PLAYLIST-TYPE:VOD`, `#EXT-X-ENDLIST`), starts at the requested position (`#EXT-X-START`), and uses the file's own time as its timeline. Every player's native controls then show the full duration and allow seeking anywhere.
- **On-demand restart.** A request for a segment that doesn't exist and isn't about to be produced restarts the conversion at that segment.
  - Segments already produced stay on disk for the session, so seeking back is instant.
  - All runs share one init segment, and timestamps are absolute.
- **Segment boundaries.**
  - Transcode: every 4 s, with forced keyframes.
  - Remux: the file's own keyframes, read in the background after scans and cached per file.
  - A remux of a file that isn't indexed yet uses today's EVENT playlist while the server indexes it.
- **Session URL.** It points at the media playlist (`index.m3u8`). WebKit's native player rejects HEVC remuxes through a master playlist (found in the spike).
- **Throttling.** On macOS/Linux the conversion pauses when it is more than about 2 minutes ahead of the player, and resumes when the player catches up. This saves CPU/GPU.
- **Pauses.** A session idle for 60 s stops its conversion but keeps its segments. It is removed after 30 min, so a paused player can resume.
- **Waiting for the first playlist.** The first playlist request waits for two segments instead of one.
- **Response offset.** The playback response gains `offset` (the timeline origin: 0 for direct and VOD, the start position for EVENT). Text subtitles are timed on that timeline.
- **Client buffers.**
  - hls.js keeps about 60 s ahead and 30 s behind, waits up to 30 s for a segment during a restart, and honours `EXT-X-START`.
  - The TV players (ExoPlayer, AVPlayer) buffer up to 60 s.

## Non-goals

- Torrent streams keep the EVENT playlist (their input is a live HTTP stream from the torrent engine).
- No custom player controls. Native controls get the full timeline from the playlist.
- No throttling on Windows (no portable way to pause a process; marked as a shortcut).
- No adaptive bitrate (one rendition per session, as today).

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `streaming`: "Streaming sessions" (VOD playlist, restart on demand, kept segments, throttling, idle stages), "Playback decision" (response `offset`, media playlist URL), "Subtitles" (timed on the session timeline).
- `library-scanning`: adds "Keyframe index".

## Impact

- `crates/lithium-server/src/playback/`:
  - new `segments.rs` (boundaries, playlist, restart decision, throttle; pure);
  - new `keyframes.rs` (parse, read), indexed by the existing analysis worker (`src/analysis.rs`);
  - `command.rs` (VOD run arguments);
  - `session.rs` (restart, two-stage reaper, throttling).
- `crates/lithium-server/src/api/stream.rs`: playlist, segment handler, `offset`, subtitles. `acquire/downloads.rs` (torrent sessions stay EVENT). `src/analysis.rs`: the keyframes job.
- Migration `0034_keyframes.sql`: `media_files.keyframes`.
- `apps/web`: `components/MediaPlayer.tsx` (offset, hls.js config). `apps/appletv`: `app/play/[file].tsx` (offset, buffer config).
- `packages/api-client`: `offset` in `PlaybackSession`.
- Disk: a session keeps its segments up to 30 min idle, roughly one file size per active session.
