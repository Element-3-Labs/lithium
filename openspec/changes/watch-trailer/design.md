## Context
TMDB lists trailers as YouTube keys (core `trailerOf` already picks the official one for Discover). The web's `TrailerPlayer` plays a key through YouTube's IFrame API. tvOS has no web view, so the Apple TV can't. Lithium already downloads its FFmpeg build on first use (`tools::ensure`).

## Decisions
- **One trailer per title**, shown as `ItemDetail.trailer: { local: bool, youtube: string | null } | null` (null: none).
- **Local trailers** are found by the scanner: a video whose stem ends in `-trailer` / `.trailer` / `_trailer`, is `trailer`, or sits in a `trailers` folder of the title's folder. They are kept in `items.trailer_path` (the first found), never as `media_files`. A movie folder's trailer belongs to its movie; a show folder's to its show.
- **TMDB key** in `items.trailer_key`, from `videos` appended to the details requests (the server's language, then English: `include_video_language=<lang>,en`). A migration marks matched movies and shows' details due, so existing titles get theirs.
- **Prepared MP4:** `POST /items/{id}/trailer` makes `<data>/trailers/<item>.mp4` if missing and answers when it's ready (a local H.264/AAC MP4 is used as is; anything else FFmpeg converts; YouTube: yt-dlp, H.264 up to 1080p + AAC, merged by our FFmpeg). `GET /items/{id}/trailer.mp4` serves it with ranges. Only people who can see the item may ask. One preparation at a time per item; the cache keeps 2 GB, oldest read first out.
- **Web apps** play a YouTube trailer through YouTube (instant, no server work) and a local one from `trailer.mp4` in `TrailerPlayer`'s video mode. **Apple TV** always asks the server, then plays `trailer.mp4` in a full-screen player (Play/Pause, Menu closes).
- **yt-dlp** is downloaded on first use from its GitHub release for the platform into `<data>/tools`, and updated (`yt-dlp -U`) when a fetch fails, once a day at most. shortcut: no JavaScript runtime is provided; formats YouTube serves only through one are skipped.

## Risks
- YouTube's terms and changes: a fetch that fails says "This trailer can't play here", nothing else breaks.
- Disk: bounded cache.
