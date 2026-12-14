## MODIFIED Requirements

### Requirement: Quality on request
A bitrate cap of 20, 8, 4, 2 or 1 Mbps SHALL make the server transcode video to fit within the cap (resolution chosen from the cap: 2160p from 20 Mbps, 1080p from 8 Mbps, 720p from 4 Mbps, 480p from 1.5 Mbps, else 360p, never above the source) with AAC audio, live, when the source exceeds the cap.

#### Scenario: Watch at 4 Mbps
- **WHEN** a 30 Mbps file is played with a 4 Mbps cap
- **THEN** the decision is `transcode` to 720p within 4 Mbps

#### Scenario: Watch at 1 Mbps
- **WHEN** a 1080p file is played with a 1 Mbps cap
- **THEN** the decision is `transcode` to 360p within 1 Mbps

### Requirement: Streaming sessions
`remux` and `transcode` SHALL be delivered as HLS (fMP4 segments) from a session URL `/api/v1/playback/{session}/master.m3u8`; `direct` from `/api/v1/playback/{session}/file` with range requests. Session ids SHALL be unguessable and SHALL authorize their own URLs, so clients need no headers. The first playlist request SHALL wait until the first segment exists. A session whose conversion is running and that is idle for 60 seconds SHALL stop and delete its files; a session whose conversion has finished, or a direct session, SHALL be kept for 10 times as long. Any request to a session URL, `HEAD` included, SHALL count as use. Starting a new session for the same user and file SHALL stop the previous one; `DELETE /api/v1/playback/{session}` SHALL stop it at once. When the number of running conversions reaches the configured maximum, a new conversion SHALL respond `503` with a plain message. Unknown or expired session ids SHALL respond `404`.

#### Scenario: Seek beyond what is ready
- **WHEN** a client seeks to a point not yet converted
- **THEN** it starts a new session at that position and playback continues from there

#### Scenario: Player closed
- **WHEN** the player closes without calling DELETE while the conversion runs
- **THEN** the session stops within about a minute and its files are removed

#### Scenario: A long pause after the conversion finished
- **WHEN** a converted title is paused for 5 minutes after its conversion finished
- **THEN** its session still answers when play resumes
