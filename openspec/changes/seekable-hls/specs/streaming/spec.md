# Spec Delta

## MODIFIED Requirements

### Requirement: Playback decision
`POST /api/v1/files/{id}/playback` takes two inputs:
- **the client's capabilities:** playable containers, video codecs, audio codecs, HLS support, HDR support, maximum height, maximum audio channels;
- **a request:** audio track, subtitle track, start position, optional bitrate cap.

It SHALL return how to play the file:
- `direct`, `remux` or `transcode`;
- a URL;
- the start position;
- the timeline offset (`offset`: the file time at the player's time 0);
- the duration;
- plain-language reasons;
- the file's audio and subtitle tracks.

The server SHALL choose, in order:
1. **direct**, when the container, the video, the chosen audio and the bitrate all fit, no subtitle must be burned in, and the chosen audio is the file's default track;
2. **remux**, when the video fits (video copied unchanged);
3. **transcode** otherwise.

Files in libraries the user cannot see SHALL respond `404`.

#### Scenario: MKV with Dolby audio in Chrome
- **WHEN** a Chrome-like client (HEVC, H.264, AAC, FLAC, Opus; no AC3; HLS via MSE) asks to play an HEVC MKV with AC3 5.1 audio
- **THEN** the decision is `remux`: video copied, audio converted to FLAC 5.1

#### Scenario: Compatible MP4
- **WHEN** a client that plays MP4/H.264/AAC asks to play such a file at original quality
- **THEN** the decision is `direct`

#### Scenario: Offset of a full-length session
- **WHEN** a client starts a transcode of a library file at 600 s
- **THEN** the response has `start` 600 and `offset` 0, and the player's time equals the file's time

### Requirement: Streaming sessions
`remux` and `transcode` SHALL be delivered as HLS with fMP4 segments, from the session URL `/api/v1/playback/{session}/index.m3u8`. `direct` SHALL be delivered from `/api/v1/playback/{session}/file`, with range requests. Session ids SHALL be unguessable and SHALL authorize their own URLs, so clients need no headers. Unknown or expired session ids SHALL respond `404`.

**Full-length playlist.** For a library file, `index.m3u8` SHALL be a VOD playlist covering the whole file when segment boundaries are known:
- **Boundaries:** every 4 s for transcode; the file's keyframes for remux, once the file is indexed.
- **Content:** `#EXT-X-PLAYLIST-TYPE:VOD`, `#EXT-X-ENDLIST`, every segment of the file, and `#EXT-X-START` at the requested position.
- **Timeline:** the file's own time.

Otherwise (a remux of a file not indexed yet, or a torrent stream), `index.m3u8` SHALL be an EVENT playlist that starts at the requested position and grows as the conversion progresses.

**Conversion.**
- The first playlist request SHALL wait until the first two segments from the start position exist.
- A request for a segment that does not exist, and is not within two segments of what the running conversion is producing, SHALL restart the conversion at that segment.
- All segments of a session SHALL share one init segment.
- Segments already produced SHALL be kept for the session.
- On macOS and Linux, the conversion SHALL pause while it is more than about 120 seconds ahead of the last requested segment, and resume when it is less than about 90 seconds ahead.

**Lifetime.**
- A session idle for 60 seconds SHALL stop its conversion, keeping its files.
- A session idle for 30 minutes SHALL be removed, with its files.
- Starting a new session for the same user and file SHALL stop the previous one.
- `DELETE /api/v1/playback/{session}` SHALL stop it at once.
- When the number of running conversions reaches the configured maximum, a new conversion SHALL respond `503` with a plain message.

#### Scenario: Full duration from the start
- **WHEN** a client starts a transcode of a 2-hour film at 0 s
- **THEN** the playlist lists segments covering the whole 2 hours, before the conversion has reached them

#### Scenario: Seek beyond what is ready
- **WHEN** the player requests the segment at 1 h 30 while the conversion is at 5 min
- **THEN** the conversion restarts at that segment, the segment is served, and playback continues from there

#### Scenario: Seek back
- **WHEN** the player seeks back to a segment that was already produced
- **THEN** the segment is served from disk without restarting the conversion

#### Scenario: Paused player
- **WHEN** a player pauses for 5 minutes and then resumes
- **THEN** its next segment requests succeed (the conversion restarts if it had stopped)

#### Scenario: File not indexed yet
- **WHEN** a client remuxes a file whose keyframes are not known yet
- **THEN** it gets an EVENT playlist starting at the requested position, and the file is indexed next

#### Scenario: Player closed
- **WHEN** the player closes without calling DELETE
- **THEN** the conversion stops within about a minute and the session and its files are removed within about 30 minutes

### Requirement: Subtitles
The playback response SHALL list subtitle tracks with language, title, whether they are forced, and whether they are text or image.
- **Text tracks** SHALL be served as WebVTT at `/api/v1/playback/{session}/subtitles/{index}.vtt`, timed on the session's timeline (shifted by the session's `offset`).
- **Embedded text tracks** of a library file SHALL be extracted from the file at most once while the file is unchanged, kept on the server, and re-timed for each session. Requests for the same track SHALL share one extraction, which SHALL finish even when the request that started it gives up.
- **Image tracks** (PGS, VobSub, DVB): choosing one SHALL burn it into the video (transcode).
- **Default:** clients SHALL default to a forced track in the audio's language when there is one.

#### Scenario: SRT subtitles in a full-length session
- **WHEN** a client asks for an SRT track's WebVTT on a VOD session started at 600 s
- **THEN** the cues keep the file's own times

#### Scenario: SRT subtitles
- **WHEN** a client asks for an SRT track's WebVTT on an EVENT session started at 600 s
- **THEN** it receives WebVTT whose cues are shifted by 600 s so they match the session's timeline

#### Scenario: Seeking with subtitles on
- **WHEN** a person seeks five times in a film with embedded subtitles shown
- **THEN** the server reads the film for the subtitles once, and each new session gets them re-timed without reading it again
