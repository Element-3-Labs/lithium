## Why

PRD FR-4 asks for torrent streaming: play a download while it is still downloading, through the same playback pipeline, with the pieces around the playhead fetched first and seeking supported. Today a download can only be watched once it is finished and imported.

## What Changes

- `GET /api/v1/downloads/{id}/files` lists a download's files (index, name, size, video or not).
- `POST /api/v1/downloads/{id}/playback` starts a playback session for one of its files (the largest video by default). It takes the same capabilities, start position, track choice and bitrate cap as library playback, and returns the same session.
  - The file is read through librqbit's streaming reader, which fetches the pieces around the read position first.
  - Seeking moves that position.
  - A paused download is resumed so the pieces can arrive.
- ffprobe and FFmpeg read the torrent through a loopback-only HTTP endpoint (`127.0.0.1`, random port, random secret path) with range support. Direct play reads the same stream through the session URL.
- **UI:** a Play button on downloads that have a video file opens the player. No progress is recorded, because a download is not a library item yet.
- Admin-only, like the rest of Downloads.

Non-goals:
- streaming a search result without adding it as a download first (Grab, then Play);
- progress and resume for downloads.

## Capabilities

### New Capabilities
- `torrent-streaming`: playing a download's files while they download.

### Modified Capabilities
None.

## Impact

- New `acquire::streaming` (loopback server, range handler shared with direct play), and `Engine::open_stream`.
- `api::stream`: session building is shared, and direct play of a torrent proxies the loopback stream.
- `api::downloads`: files and playback endpoints.
- UI: `MediaPlayer` takes a download source; the Downloads page gets Play buttons.
