## Context

`ManagedTorrent::stream(file_id)` returns a `FileStream` (`AsyncRead + AsyncSeek`). It prioritises the pieces from the current position and waits for missing ones. The playback pipeline (`playback::decide`, `Transcoder::start`, `api::stream`) takes an input path, ffprobes it, decides, and runs FFmpeg to HLS, or serves the file directly for direct play.

## Decisions

### A loopback stream server

FFmpeg and ffprobe need a seekable input they can open themselves. A tiny HTTP server is started lazily by the engine:
- it binds `127.0.0.1:0`;
- it serves `GET /{secret}/{info_hash}/{file}` with `Range` support from a fresh `FileStream` per request;
- the secret is 32 random bytes, hex-encoded and kept in memory, so other local users can't guess the URL.

An HTTP URL works anywhere FFmpeg and ffprobe take an input path, so the transcoder needs no change.

Rejected alternatives:
- piping to stdin: no seeking, and MP4s with the index at the end break;
- reading the partial file on disk: missing pieces read as zeros.

### Range responses

One function turns a `FileStream` and a `Range` header into a `206` (or `200`) streaming response:
- single ranges only;
- a suffix range is supported;
- an unsatisfiable range gives `416`.

The same function serves the loopback server and direct play in the session (`/playback/{session}/file`): when a session's input is the loopback URL, the handler opens the stream itself rather than `ServeFile`.

### Sessions

Download sessions use `file_id = -download_id`, so they never collide with library files when the transcoder replaces a user's previous session on the "same file". Probing uses the existing `media::probe` with the URL, with no caching: the download changes as it completes, and probing is quick because only the header pieces are needed.

### Picking the file and resuming

The default file is the largest video, judged by the library video rules. Before streaming, a paused download is resumed, and a completed one that stopped seeding is resumed too. A download without metadata yet answers `409` ("still looking for peers").

## Risks

- **Slow swarms.** With slow peers, FFmpeg may wait. The existing first-segment wait (20 s) answers "still being prepared", and the player shows it.
- **Range requests per seek.** Each seek opens a new `FileStream`. librqbit supports concurrent streams on one torrent.
