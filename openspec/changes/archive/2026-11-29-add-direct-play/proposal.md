# Proposal: add-direct-play

## Why

Libraries can be browsed but nothing can be played. Direct play, meaning the original file streamed over HTTP with seeking, is the first and cheapest delivery mode in PRD FR-4 and covers most files on capable clients (desktop, Android TV, web for MP4/WebM). Clients also need to know what a file contains (codecs, resolution, tracks) to decide whether they can play it, and users expect resume and watched state.

Implements PRD **FR-4** (direct play level), **FR-13** (client API), the playing/watched state part of **FR-15**, and the time-to-first-frame goal of **G5/G1** on LAN (range requests, no transcoding).

## What Changes

- **Streaming:** `GET /api/v1/files/{id}/stream` serves a media file with HTTP range requests (`206`), `HEAD`, conditional requests and a correct content type, to users who can see its library.
- **Media info:** `GET /api/v1/files/{id}/info` returns container, duration, bitrate and video, audio and subtitle streams (codec, resolution, HDR, channels, language, default/forced), read with `ffprobe` once and cached until the file changes.
- **Playback state per user:** report progress (`PUT /api/v1/items/{id}/progress`), mark watched or unwatched (an item and everything below it), resume position and play count on items, and a **continue watching** list.
- **Configuration:** `ffprobe` path setting (default: found on `PATH`). Without ffprobe, streaming still works and media info responds `503`.

## Non-goals

- Remuxing, transcoding, adaptive streaming (HLS), subtitle extraction or burn-in (M4).
- Torrent streaming (M4), stream tokens for external players and casting (M5).
- Background probing of whole libraries, intro/credits detection.

## Capabilities

### New Capabilities
- `streaming`: direct file streaming and media information.
- `playback-state`: per-user progress, watched state and continue watching.

### Modified Capabilities
- `server-runtime`: layered configuration gains the `ffprobe` setting.

## Impact

- **Code:** `src/media.rs` (ffprobe), `src/api/{files,playback}.rs`, item responses gain user state, migration `0005_playback.sql`, config field.
- **Runtime:** requires `ffprobe` (FFmpeg) for media info. CI installs FFmpeg.
