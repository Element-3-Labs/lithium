## MODIFIED Requirements

### Requirement: Streaming sessions
`remux` and `transcode` SHALL be delivered as HLS (fMP4 segments) from a session URL `/api/v1/playback/{session}/master.m3u8`; `direct` from `/api/v1/playback/{session}/file` with range requests. A session asked for a **progressive** output (for devices that can't play HLS, such as DLNA TVs) SHALL instead deliver `remux` and `transcode` as one continuous MPEG-TS stream from `/api/v1/playback/{session}/stream.ts`, starting at the session's start position, with no range support (`Accept-Ranges: none`), with DLNA streaming headers (`transferMode.dlna.org: Streaming`, `contentFeatures.dlna.org`), and with chosen subtitles burned into the picture. Session ids SHALL be unguessable and SHALL authorize their own URLs, so clients need no headers. The first playlist request SHALL wait until the first segment exists. A session idle for 60 seconds SHALL stop and delete its files; starting a session SHALL NOT stop another one (two quick starts of one file can finish in any order, and only the client knows which it keeps: it closes the other with `DELETE`); `DELETE /api/v1/playback/{session}` SHALL stop it at once. When the number of running conversions reaches the configured maximum, a new conversion SHALL respond `503` with a plain message. Unknown or expired session ids SHALL respond `404`.

#### Scenario: Seek beyond what is ready
- **WHEN** a client seeks to a point not yet converted
- **THEN** it starts a new session at that position and playback continues from there

#### Scenario: Player closed
- **WHEN** the player closes without calling DELETE
- **THEN** the session stops within about a minute and its files are removed

#### Scenario: A TV that can't play HLS
- **WHEN** a progressive session converts an MKV with HEVC video at 30:00
- **THEN** `GET …/stream.ts` streams H.264 and AAC in MPEG-TS from 30:00, as one continuous response, and the session stays alive while the response is being read

#### Scenario: Two quick starts of one file
- **WHEN** a player starts a file twice in a row and keeps the second session, but the first request finishes last
- **THEN** the second session keeps playing, and the player's `DELETE` stops the first
