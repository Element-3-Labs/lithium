## Context

The Apple TV's player is react-native-video 6 over AVPlayer. Converted sessions are HLS media playlists with relative `init.mp4` and `segNNNNN.m4s` (4 s each) under `/api/v1/playback/{session}/`, authorized by the session id. A playlist is complete (VOD) once the server has converted the file, else it grows (EVENT) and AVPlayer reloads it. AVPlayer can't be made to load further ahead, and custom URL schemes (`AVAssetResourceLoader`) don't work for HLS media segments; a local HTTP server does.

## Decisions

- **A local proxy, path-preserving**: `http://127.0.0.1:<port>/<origin-id>/api/v1/playback/{session}/index.m3u8?<query>` maps to the same path on the server; relative segment URLs in the playlist resolve through it with no rewriting. `<origin-id>` is the server's origin, base64url, so one proxy serves any server.
- **Playlists pass through** (never cached: a growing one changes). The proxy reads each playlist it passes, to know the segments and their lengths.
- **Segments**: served from the cache folder when present; otherwise fetched from the server, streamed to AVPlayer and stored. When AVPlayer asks for segment N, a prefetcher loads N+1… in order, 2 at a time, until 10 minutes past N are held or 1 GB is on disk; segments more than 1 minute behind N are deleted. A failed fetch is retried with growing waits (1, 2, 4… up to 15 s); AVPlayer asking for a segment that isn't there yet waits for the one being fetched instead of fetching it twice.
- **Cache folder**: `Caches/read-ahead/<session>/`, removed when the player closes (`stop()`), and the whole folder emptied at app start (a crash leaves nothing behind for long).
- **Server**: NWListener on 127.0.0.1, an ephemeral port, HTTP/1.1, `GET`/`HEAD`, one request per connection (`Connection: close`), single `Range` honoured on cached segments. Started once, on first use.
- **JS**: `readAhead.url(absoluteUrl)` returns the local URL when the native module is there and the stream is HLS, else the URL unchanged; `readAhead.held()` gives the seconds held past the position for the wait reports; `readAhead.stop(session)` on close.
- **Shared Swift**: one `ReadAhead.swift`, copied into the iPhone app's Capacitor plugin with a comment naming the other copy (the projects don't share Swift, as `BassTap`).
- **Android TV**: `DefaultLoadControl` min 30 s, max 600 s, target 200 MB, time over size off (the bytes cap wins on a small Fire TV).

## Risks

- tvOS may purge Caches under pressure: a purged segment is fetched again.
- 1 GB on disk at most while playing; removed on close.
- A bug in the proxy would break playback: the JS falls back to the server URL if the proxy doesn't start, and the e2e plays a film through it in the simulator.
