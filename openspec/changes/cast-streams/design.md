# Design

## Context
Casting needs a file at two server spots:
- `cast::play` (`api/cast.rs`) resolves `media_files` into `Grant.file` and `cast_dlna::play`'s `file`;
- `grant_playback` and DLNA `load` call `stream::start_file(file)`.

On the browser, Chromecast, AirPlay and Remote Playback call `deviceSession(server, fileId)`, which is `POST /files/{id}/playback` with `lan`.

Streams already produce a `PlaybackSession` from `stream_items::play`, with the same URL forms (`/playback/{sid}/file|stream.ts|index.m3u8`, fetchable on the LAN by its id). Its `item.stream` events go out as it starts.

## Goals / Non-Goals
**Goals:**
- every cast target plays streams;
- the same code path as Play;
- progress shown to the caster.

**Non-Goals:** remote (non-LAN) casting; choosing a release.

## Decisions
- **One media source type.** `enum Media { File(i64), Stream }` replaces `file: i64` in `Grant` and in the DLNA cast. `Media::Stream` starts with the core of `stream_items::play`, refactored into `stream_items::start(state, user, item, request) -> Result<PlaybackSession>` and called with the caster as the user. `start_file` stays for files.
- **LAN addresses.** `/items/{id}/playback` honours `request.lan` like `/files/{id}/playback` does (`session.on_lan(base)`), so DLNA and the browser's device paths use it unchanged.
- **The browser.** `deviceSession` gains an item form: with no `fileId`, it calls `POST /items/{id}/playback`. `CastButton` enables devices when there's a file *or* the item streams (`item.stream_state === 'available'`).
- **DLNA's MIME type.** For direct play it comes from the session's source name (the torrent file name the session keeps) instead of `media_files.path`.
- **Seeks.** DLNA restarts `load` with `Media::Stream`. `stream_items::start` already prefers the kept release, and a fresh `kept` (24 h) skips the search.
- **Progress.** A small shared hook `useStreamStep(server, itemId)` (from MediaPlayer's `useEvents` + `STREAM_STEPS`) serves MediaPlayer and the "Play on…" row. The receiver's MediaPlayer gets `streams` from the `cast.play` payload (`streams: true`).
- **Poster.** `poster.jpg` for a session with `file_id <= 0` looks up the download's item (`media_downloads` / the session's item id) and serves its poster.
- **Timeouts.**
  - `POST /cast/{receiver}/play` for DLNA answers once the session exists (it already awaits `load`). The web request uses a long timeout, and the row shows the steps meanwhile.
  - Lithium receivers get the grant at once and start the stream themselves (`grant_playback`).

## Risks / Trade-offs
- **Slow first bytes:** some TVs give up on a `/file` URL whose first bytes are slow. Starting the session before handing the URL reduces this (the torrent is connected by then), but slow swarms remain a risk.
- **Shared progress events:** `item.stream` events go to every client by item id, so two people starting the same title see each other's steps. Acceptable at the expected load; noted.
