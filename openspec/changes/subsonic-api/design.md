## Context

Subsonic clients speak a query-string API (`/rest/getAlbum.view?u=…&t=…&s=…&v=…&c=…&f=json&id=…`). Lithium's music is `items` rows (artist → album → track) with access rules in SQL (`item_visible`), files streamed by `files::stream`, artwork by `items::image_file`, lyrics by `library::lyrics`, history by `playback::record_progress`, favourites as the built-in Favorites playlist.

## Goals / Non-Goals

**Goals:** the shapes picky clients expect (element nesting, ids as strings, arrays for repeated elements, HTTP 200 with a `failed` status for errors); every read and write through the person's own rights; no copy of logic that already exists.

**Non-Goals:** podcasts, radio, shares, jukebox, chat, video, bookmarks, user admin, `startScan`; remote access over iroh; fields the library doesn't store (disc number, ReplayGain, multiple artists).

## Decisions

- **One handler, `/rest/{method}`, inside `api::router`** (before the UI fallback), not in the OpenAPI document (like `/mcp`). Query string and form body are merged; repeated keys kept.
- **One response builder**: each method returns a `serde_json::Value`; JSON wraps it in `subsonic-response`, XML converts it (`xml.rs`): scalars become attributes, objects and arrays child elements, a `value` key text. No per-type XML derives.
- **App password, not the account password**: Subsonic's token form needs the plain password on the server (`md5(password + salt)`), so it is a separate random secret (24 readable characters) sealed with `share::secrets` (ChaCha20-Poly1305), one per person, compared in constant time. Failed sign-ins use `LoginThrottle` under `subsonic:<username>`, so a client with an old password doesn't lock the person's web sign-in.
- **The request acts as the person** (`CurrentUser` without a session), so access rules apply unchanged; reused handlers (`files::stream`, playlist handlers) are called as functions.
- **Ids are item ids** (unique across artists, albums and tracks) and playlist ids, as strings. Cover art ids are the id of the item whose picture is shown (an artist without one: its newest album's; a song: its album's); music with only a drawn (SVG) cover has none, as clients can't show SVG.
- **Stars are the person's Favorites**, ratings `user_ratings` (1–5 stored as 2–10), scrobbles a full play through `record_progress`.
- **The play queue is its own table** (`subsonic_queues`), not a `user_sync` entry: its item ids are this server's, and sync entries travel to the person's other servers.
- **Conversion**: the original file unless a format other than the file's, or a `maxBitRate` below the file's, is asked; then FFmpeg to MP3 (libmp3lame), Opus (libopus, in Ogg) or AAC (ADTS), at `maxBitRate` (default 192), streamed with `kill_on_drop`. An FFmpeg without LAME or libopus (the one Lithium downloads has neither) converts to AAC instead.

## Risks / Trade-offs

- [The app password is readable by the server] → it is sealed at rest, random, revocable, and opens music only.
- [Empty-query search lists the whole library, page by page] → pages are capped at 500 per kind.
- [Converted streams have no length or ranges] → clients that need seeking within a conversion use `timeOffset`; the original file keeps ranges.
