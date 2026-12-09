## Why

The server casts video to DLNA renderers, but music doesn't play well on speakers: tracks go out as a video item in an MPEG-TS stream, one at a time, and a Sonos group shows up once per speaker. People with Sonos or another DLNA speaker should send an album or a queue there and drive it from Lithium.

## What Changes

- **Music on DLNA renderers:** a track plays as itself when the renderer says it takes its format (FLAC, MP3, AAC/M4A, WAV, Ogg/Opus), with its real MIME type; otherwise the server converts it to a plain FLAC stream, or MP3 when the renderer doesn't take FLAC. The metadata is a music track: title, artist, album, album cover (a LAN URL the speaker reads without signing in, authorized by the playback session like the stream) and duration.
- **A queue on the speaker:** casting music sends the queue (its tracks and where to start). The server moves to the next track when one plays to its end, and Next, Previous and a jump to any track work from the remote bar. The state the remote bar gets names the track playing and its place in the queue. `TRANSITIONING` is not an end. Each finished track is saved as progress, so it counts as played and is scrobbled.
- **Sonos:** each group is listed once, named after its rooms ("Living room + Kitchen"), and played on its coordinator. Grouped speakers aren't listed apart.
- **Speakers and TVs:** a renderer that takes no video, or a Sonos, is a `speaker` receiver ("Speaker", a speaker icon); other renderers stay "Smart TV". Video can't be sent to a speaker: the dialog hides speakers for video and the server refuses it.
- **Web:** the music bar gets "Play on…"; picking a speaker hands it the queue, and the remote bar shows the track, Previous, Next and the queue to jump in.
- **Tests:** `LITHIUM_DLNA_RENDERERS` (description URLs, comma-separated) adds renderers at start without SSDP, and lets the server talk to loopback renderers. It is for tests and setups where SSDP can't reach a renderer.

## Decisions

- Advancing happens when the renderer stops within 5 s of the track's end (it played to the end); a stop earlier (from the speaker's own app) ends the cast. No gapless yet: `SetNextAVTransportURI` is left for later (a second of silence between tracks).
- Only DLNA renderers (speakers and TVs) get the queue. Lithium screens still play a single title; AirPlay and Chromecast aren't offered for music from the music bar.
- When the cast ends, the queue isn't moved back to this device.
- Sonos groups are read (`GetZoneGroupState`) when the "Play on…" list is asked for.

## Capabilities

### New Capabilities
- `speakers`: music to DLNA speakers and Sonos groups, with a queue the server plays through.

### Modified Capabilities

## Impact

- Server: `dlna.rs` (Sonos topology, device-scoped services, music DIDL, speaker kind, `LITHIUM_DLNA_RENDERERS`), `api/cast_dlna.rs` (audio profile, queue, next/previous/jump), `api/cast.rs` (`speaker` kind, queue in `CastPlay`, new controls), `playback/decide.rs` and `playback/command.rs` (progressive FLAC/MP3 for music), `api/stream.rs` (stream names, a track's poster is its album's cover).
- Web: `CastButton.tsx`, `CastBar.tsx`, `lib/cast.ts`, `MediaPlayer.tsx` (music bar); API client regenerated.
- Tests: `tests/it/dlna.rs`; e2e `cast-speaker.mjs` with a stand-in Sonos in `run.mjs`.
