# Proposal

## Why
"Play on…" works only for titles with a file on the server. A streaming library's title has none until Lithium's player starts its torrent, so it can't be sent to another Lithium app, a DLNA speaker or TV, a Chromecast or an AirPlay device. Today the button is hidden on those titles (FR-4 streaming, FR-7 torrent engine, casting).

## What Changes
- **The server can start a stream for a cast.** A cast of a streaming title resolves its release and starts its torrent exactly as Play does: the kept release first, up to three releases. The playback session that results is what the screen plays.
- **Other Lithium apps:** the cast grant carries the title instead of a file. The receiving app starts playback from the grant as today, and shows "Finding a source…" / "Connecting to peers…" while it waits.
- **DLNA renderers:** the server starts the stream first, then hands the renderer the session's local-network address. Seeks and track changes reuse the session's release; they don't search again.
- **Chromecast, AirPlay, Remote Playback:** the browser asks for a stream session of the title, with local-network addresses (`POST /items/{id}/playback` with `lan`), and sends it to the device.
- **The caster sees the progress.** "Play on…" shows the stream's step on the target's row ("Finding a source…", "Connecting to peers…") until it plays, or why it failed.
- **"Play on…" is shown again** on streaming titles.
- **Session posters:** a streamed session's `poster.jpg` comes from its title (devices show the poster, not a blank).

## Capabilities

### New Capabilities
- `cast-streams`: sending a streaming library's title to another screen. It covers Lithium apps, DLNA, Chromecast and AirPlay.

### Modified Capabilities
- None.

## Non-goals
- Casting a stream to a device outside the local network.
- Keeping a torrent alive after the cast ends (it follows the stream cache rules).
- Choosing the release from the cast menu.
