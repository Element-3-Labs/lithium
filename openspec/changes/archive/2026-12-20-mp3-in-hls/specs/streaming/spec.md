## MODIFIED Requirements

### Requirement: Quality is preserved
The server SHALL never lower resolution, drop HDR or convert lossless audio to lossy audio unless the client cannot play it or the user requested a lower bitrate. Converted audio SHALL be FLAC when the client supports FLAC and no bitrate cap applies, otherwise AAC; channels SHALL be kept up to the client's maximum. MP3 audio SHALL never be copied into HLS segments, even for a client that plays MP3 files: it is converted like audio the client cannot play. Re-encoded video SHALL be HEVC 10-bit with HDR10 metadata when the source is HDR and the client supports HEVC and HDR, otherwise H.264, with HDR sources tone-mapped to SDR.

#### Scenario: HDR on an SDR client
- **WHEN** a client without HDR support plays an HDR HEVC file
- **THEN** the decision is `transcode` to H.264 with tone-mapping, at the source resolution if the client supports it

#### Scenario: 4K HDR on an HDR client
- **WHEN** a client supporting HEVC, HDR and 2160p plays a 4K HDR HEVC file
- **THEN** the video is not re-encoded

#### Scenario: An old AVI with MP3 audio in Chrome
- **WHEN** a Chrome-like client (which plays MP3 files) plays an AVI with Xvid video and MP3 audio
- **THEN** the audio is converted (FLAC, or AAC), not copied, and the video plays

#### Scenario: A plain MP3 file
- **WHEN** a client that plays MP3 files plays an MP3 song
- **THEN** the decision is `direct`
