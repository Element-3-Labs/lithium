# Design

## Context

`apply()` stores a match's `poster_url` and `backdrop_url` through `store_artwork`, then extracts a palette. Episodes reach it from `process_show_child` with TVmaze stills. `store_artwork(.., Source::Download(None))` already clears the cached copy and any file Lithium wrote next to the media, and keeps the owner's files. The image route (`image_file` in `api/items.rs`) serves, in order: the local file, the stored copy, then the remote URL through a memory cache. `item_columns()` builds `poster_url` through `poster_url(alias)`. The FFmpeg path is `state.transcoder.ffmpeg`.

## Decisions

- **Frames are made on request, not ahead.** Only episodes someone looks at cost anything. Nothing queues up and nothing goes stale. A frame taken from the file at full resolution looks better than a 320 px tile cut from the preview sheets. Alternative: cutting frames in the thumbnail worker, which produces 22k images nobody may look at, and only after the sheets exist.
- **FFmpeg:** `-ss <20% of probe duration> -i <file> -map 0:V:0 -frames:v 1 -vf scale='min(1280,iw)':-2 -q:v 3`. Seeking before `-i` keeps it fast. The result is written to `images/<episode>/frame-<file id>.jpg` and served through `images::variant`, so `?width=` works as for any artwork. A failure writes `frame-<file id>.failed`. A changed file gets a new file id, so it is tried again. A `tokio::sync::Semaphore` with 2 permits limits concurrent frames.
- **Fallback** is the show's backdrop: the image route calls itself for the show with `backdrop`.
- **`poster_url` for episodes:** their own picture's URL when they have one. Otherwise an episode with a media file gets `/api/v1/items/<id>/images/poster?v=f<file id>`.
- **Colours** are decided when the data is read: `CASE WHEN kind = 'episode' THEN coalesce(season.colors, show.colors) ELSE colors END`.
- **No provider images for episodes:** `process_show_child` clears `poster_url` and `backdrop_url` before `apply`. `store_artwork` also turns any source into `Download(None)` for episodes, so the artwork pass clears old copies through the existing code.
- **Clean-up of old stills:** a migration clears `poster_remote`, `backdrop_remote` and `colors` of episodes, and sets `artwork_pending = 1` only on those with a stored still or a file Lithium wrote (`written_files`). The owner's own episode pictures are not queued. The existing artwork pass then removes them, keeps the owner's files, and shows progress.

## Risks / Trade-offs

- [The first view of a long season starts up to two FFmpeg runs at a time, each well under a second] → The client loads rows lazily, and every frame is cached after that.
- [HDR frames look washed out] → Accepted for now (see Non-goals).
- [Frames from older files stay on disk after the file changes] → Making a new frame removes the item's other `frame-*` files.
