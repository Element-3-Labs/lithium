## Context
The player's scrubber (change `plex-player`) has a hover tooltip. The server already runs FFmpeg for transcoding (`Transcoder.ffmpeg`) and has background jobs (scanner, metadata agent, acquire monitor) that react to `library.scan` events.

## Goals / Non-Goals
**Goals:** preview frames for seeking, made ahead of time, cheap on CPU and disk.
**Non-Goals:** BIF/Roku trickplay format, chapter images, user-tunable intervals. Keyframe analysis for `seekable-hls` and intro detection will reuse the worker later, but they are not built here.

## Decisions
- **One FFmpeg run per file:** `-skip_frame nokey -i IN -an -sn -vf fps=1/10,scale=320:-2,showinfo,tile=10x10 -q:v 5 sheet%03d.jpg`. Decoding only keyframes keeps it to seconds per film. The frame shown for a time is the last keyframe before it, which is what Plex does too.
- **Sheets, not single frames:** 100 tiles per JPEG means 8 requests for a 2-hour film instead of 720.
- **Layout record:** a `thumbnails` table keyed by `file_id` (`ON DELETE CASCADE`) with the state (`ready`/`failed`), interval, tile size, grid and count. The tile size comes from the first sheet's dimensions (`image::image_dimensions`), so it matches FFmpeg's rounding exactly. The count is the frames FFmpeg actually put in the sheets (a `showinfo` filter before `tile`, one log line per frame), so there are no blank tiles after a file's last keyframe. Clients clamp to it.
- **Worker:** `analysis::Analysis` holds a priority queue and a `Notify`. Each pass first takes prioritized ids, then the next video file with no `thumbnails` row (newest first). Then it sleeps until notified. Orphan folders (no matching `media_files` row) are removed at the start of each pass, which covers the cascade.
- **Atomic output:** sheets are written to `<id>.tmp/`, then renamed to `<id>/`, so a crash never leaves half a set.

## Risks / Trade-offs
- **Sparse keyframes:** a file with few keyframes gets fewer tiles, and the last tile then stands for the end of the file.
- **Busy CPU:** a big first scan queues the whole library. The worker runs one FFmpeg at a time at normal priority. Shortcut: no nice/ionice; add it if users report busy servers.
