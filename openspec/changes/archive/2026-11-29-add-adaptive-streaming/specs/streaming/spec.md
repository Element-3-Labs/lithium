# Spec Delta

## ADDED Requirements

### Requirement: Playback decision
`POST /api/v1/files/{id}/playback` with the client's capabilities (playable containers, video codecs, audio codecs, HLS support, HDR support, maximum height, maximum audio channels) and a request (audio track, subtitle track, start position, optional bitrate cap) SHALL return how to play the file: `direct`, `remux` or `transcode`, a URL, the start position, the duration, plain-language reasons, and the file's audio and subtitle tracks. The server SHALL choose, in order: **direct** when the container, video, chosen audio and bitrate all fit and no subtitle must be burned in and the chosen audio is the file's default track; **remux** when the video fits (video copied unchanged); **transcode** otherwise. Files in libraries the user cannot see SHALL respond `404`.

#### Scenario: MKV with Dolby audio in Chrome
- **WHEN** a Chrome-like client (HEVC, H.264, AAC, FLAC, Opus; no AC3; HLS via MSE) asks to play an HEVC MKV with AC3 5.1 audio
- **THEN** the decision is `remux`: video copied, audio converted to FLAC 5.1

#### Scenario: Compatible MP4
- **WHEN** a client that plays MP4/H.264/AAC asks to play such a file at original quality
- **THEN** the decision is `direct`

### Requirement: Quality is preserved
The server SHALL never lower resolution, drop HDR or convert lossless audio to lossy audio unless the client cannot play it or the user requested a lower bitrate. Converted audio SHALL be FLAC when the client supports FLAC and no bitrate cap applies, otherwise AAC; channels SHALL be kept up to the client's maximum. Re-encoded video SHALL be HEVC 10-bit with HDR10 metadata when the source is HDR and the client supports HEVC and HDR, otherwise H.264, with HDR sources tone-mapped to SDR.

#### Scenario: HDR on an SDR client
- **WHEN** a client without HDR support plays an HDR HEVC file
- **THEN** the decision is `transcode` to H.264 with tone-mapping, at the source resolution if the client supports it

#### Scenario: 4K HDR on an HDR client
- **WHEN** a client supporting HEVC, HDR and 2160p plays a 4K HDR HEVC file
- **THEN** the video is not re-encoded

### Requirement: Quality on request
A bitrate cap of 20, 8, 4 or 2 Mbps SHALL make the server transcode video to fit within the cap (resolution chosen from the cap: 2160p from 20 Mbps, 1080p from 8 Mbps, 720p from 4 Mbps, else 480p, never above the source) with AAC audio, live, when the source exceeds the cap.

#### Scenario: Watch at 4 Mbps
- **WHEN** a 30 Mbps file is played with a 4 Mbps cap
- **THEN** the decision is `transcode` to 720p within 4 Mbps

### Requirement: Streaming sessions
`remux` and `transcode` SHALL be delivered as HLS (fMP4 segments) from a session URL `/api/v1/playback/{session}/master.m3u8`; `direct` from `/api/v1/playback/{session}/file` with range requests. Session ids SHALL be unguessable and SHALL authorize their own URLs, so clients need no headers. The first playlist request SHALL wait until the first segment exists. A session idle for 60 seconds SHALL stop and delete its files; starting a new session for the same user and file SHALL stop the previous one; `DELETE /api/v1/playback/{session}` SHALL stop it at once. When the number of running conversions reaches the configured maximum, a new conversion SHALL respond `503` with a plain message. Unknown or expired session ids SHALL respond `404`.

#### Scenario: Seek beyond what is ready
- **WHEN** a client seeks to a point not yet converted
- **THEN** it starts a new session at that position and playback continues from there

#### Scenario: Player closed
- **WHEN** the player closes without calling DELETE
- **THEN** the session stops within about a minute and its files are removed

### Requirement: Subtitles
The playback response SHALL list subtitle tracks with language, title, whether they are forced, and whether they are text or image. Text tracks SHALL be served as WebVTT at `/api/v1/playback/{session}/subtitles/{index}.vtt`, timed for the session's start. Choosing an image track (PGS, VobSub, DVB) SHALL burn it into the video (transcode). Clients SHALL default to a forced track in the audio's language when there is one.

#### Scenario: SRT subtitles
- **WHEN** a client asks for an SRT track's WebVTT on a session started at 600 s
- **THEN** it receives WebVTT whose cues are shifted so they match the session's timeline

### Requirement: Hardware acceleration
On start, the server SHALL detect which H.264 and HEVC encoders work (hardware first: VideoToolbox, NVENC, Quick Sync; then software) and use the best one, unless `hardware_acceleration` is `none`. Admins SHALL see the chosen encoders and active sessions at `GET /api/v1/system/transcoding`.

#### Scenario: Mac server
- **WHEN** the server starts on a Mac with VideoToolbox
- **THEN** H.264 and HEVC transcodes use VideoToolbox
