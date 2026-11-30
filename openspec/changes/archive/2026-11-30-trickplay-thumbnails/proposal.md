## Why
Seeking in the player is blind: the scrubber shows a time but no picture. Plex shows a preview frame under the pointer, which makes finding a scene fast.

## What Changes
- The server makes preview thumbnails for each video file in the background: one frame every 10 s, packed 100 to a JPEG sheet.
- A background analysis worker handles one file at a time. It wakes at startup, after each library scan, and when a client asks for thumbnails that don't exist yet (that file goes first).
- New endpoints: `GET /api/v1/files/{id}/thumbnails` (the sheet layout) and `GET /api/v1/files/{id}/thumbnails/{n}` (a sheet image).
- The player's scrubber tooltip shows the frame for the hovered time when thumbnails exist.

## Capabilities
### New Capabilities
- `preview-thumbnails`: making, storing and serving seek preview thumbnails.

### Modified Capabilities
None. The player preview falls under `plex-player`'s scrubber requirement.

## Impact
- **Server:** `src/analysis.rs` (worker + thumbnails), migration `0029_thumbnails.sql`, `src/api/files.rs`, router, and startup in `lib.rs`.
- **Disk:** about 30–60 KB per sheet in `data_dir/thumbnails/<file_id>/`. A 2-hour film needs 8 sheets.
- **CPU:** FFmpeg decodes keyframes only, one file at a time.
- **Web:** the `Scrubber` tooltip.
