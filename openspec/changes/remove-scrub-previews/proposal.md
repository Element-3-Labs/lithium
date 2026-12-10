# Proposal

## Why

Seek preview thumbnails are frames every 10 s, packed in 10×10 JPEG sheets and shown over the scrubber. They cost every server:
- a long FFmpeg pass over each film and episode;
- disk space in `<data_dir>/thumbnails`;
- a background job that competes with playback for the disks.

The product owner decided to drop them entirely. The scrubber shows the time, and the server only reads media info in the background (FR-4 streaming, W-x player controls).

## What Changes

- **Server.**
  - The background analysis job only reads media info with ffprobe. It is named "Reading files", and what it has left counts only the files not read yet.
  - Sheet making goes, and so do `GET /files/{id}/thumbnails` and `GET /files/{id}/thumbnails/{n}`.
  - The "No preview thumbnails" item leaves the overview's attention list.
- **Data.**
  - A migration drops the `thumbnails` table.
  - At start, the server deletes `<data_dir>/thumbnails` in the background, so existing servers get the disk space back. This is best effort, and the result is logged.
- **Backups.** The "Preview pictures" part goes from backup settings, backups and restores. A restore no longer moves a `thumbnails` folder into place.
- **Web and Apple TV players.**
  - The scrubber shows the time over the handle, without a picture.
  - Core's `ThumbnailLayout` and `tileAt` go. The scrubbing steps (`SCRUB_*`) stay.
- **Docs and website.** These go:
  - the thumbnails entries in the install guide's data folder and backup lists;
  - the "Find the scene" section of the TV shows page.
- **Specs.**
  - The `preview-thumbnails` capability is removed.
  - The streaming spec's share requirement no longer lists preview thumbnails.

## Non-goals

- **Other pictures stay as they are:** posters, backdrops, episode stills, video thumbnails, image caching and `library/pictures`.
- **No other kind of seek preview,** such as frames made on demand from keyframes.
- **Old backups still restore.** Their `thumbnails` folder and table are dropped.
