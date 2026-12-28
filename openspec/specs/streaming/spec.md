# streaming Specification

## Purpose
Lets clients play media files directly from the server, with seeking, and learn what a file contains so they can decide whether they can play it as is.

## Requirements

### Requirement: Direct file streaming
`GET /api/v1/files/{id}/stream` SHALL return the media file's bytes with a content type matching its extension (e.g. `video/mp4`, `video/x-matroska`, `audio/flac`), `Accept-Ranges: bytes`, and `ETag`/`Last-Modified` headers. A `Range` request SHALL return `206` with the requested bytes and `Content-Range`; an unsatisfiable range SHALL return `416`. `HEAD` SHALL return the same headers without a body. Files in libraries the user cannot see, and unknown ids, SHALL respond `404`.

#### Scenario: Seek in a movie
- **WHEN** a player requests `Range: bytes=1000-1999` of a movie file
- **THEN** the server responds `206` with exactly those 1000 bytes and `Content-Range: bytes 1000-1999/<size>`

#### Scenario: Hidden library
- **WHEN** a user requests the stream of a file in a library they were not granted
- **THEN** the server responds `404`

### Requirement: File removed after indexing
If an indexed file no longer exists on disk when it is streamed, the server SHALL respond `404` and request a scan of its library.

#### Scenario: File deleted outside Lithium
- **WHEN** a client streams a file that was deleted from disk since the last scan
- **THEN** it receives `404` and the library is rescanned

### Requirement: Media information
`GET /api/v1/files/{id}/info` SHALL return the file's container format, duration in seconds, overall bitrate, size, and its streams: video (codec, profile, width, height, frame rate, bit depth, HDR format when present), audio (codec, channels, sample rate, language, title, default) and subtitles (codec, language, title, default, forced). The information SHALL be read once and reused until the file changes. When the probe tool is not available the endpoint SHALL respond `503`; when the file cannot be read as media it SHALL respond `422`.

#### Scenario: Client decides it can direct play
- **WHEN** a client requests the info of an H.264/AAC MP4 file
- **THEN** it receives container `mp4`, a video stream with codec `h264`, width and height, and an audio stream with codec `aac`

#### Scenario: Cached probe
- **WHEN** the info of the same unchanged file is requested twice
- **THEN** the probe tool runs only once

### Requirement: Playback decision
`POST /api/v1/files/{id}/playback` with the client's capabilities (playable containers, video codecs, audio codecs, HLS support, HDR support, maximum height, maximum audio channels) and a request (audio track, subtitle track, start position, optional bitrate cap) SHALL return how to play the file: `direct`, `remux` or `transcode`, a URL, the start position, the duration, plain-language reasons, and the file's audio and subtitle tracks. The server SHALL choose, in order: **direct** when the container, video, chosen audio and bitrate all fit and no subtitle must be burned in and the chosen audio is the file's default track; **remux** when the video fits (video copied unchanged); **transcode** otherwise. Files in libraries the user cannot see SHALL respond `404`.

#### Scenario: MKV with Dolby audio in Chrome
- **WHEN** a Chrome-like client (HEVC, H.264, AAC, FLAC, Opus; no AC3; HLS via MSE) asks to play an HEVC MKV with AC3 5.1 audio
- **THEN** the decision is `remux`: video copied, audio converted to FLAC 5.1

#### Scenario: Compatible MP4
- **WHEN** a client that plays MP4/H.264/AAC asks to play such a file at original quality
- **THEN** the decision is `direct`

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
The playback response SHALL list subtitle tracks with language, title, whether they are forced, and whether they are text or image. Text tracks SHALL be served as WebVTT at `/api/v1/playback/{session}/subtitles/{index}.vtt`, timed for the session's start. An embedded text track of a library file SHALL be extracted from the file at most once while the file is unchanged, kept on the server, and re-timed for each session. Requests for the same track SHALL share one extraction, which SHALL finish even when the request that started it gives up. Choosing an image track (PGS, VobSub, DVB) SHALL burn it into the video (transcode). Clients SHALL default to a forced track in the audio's language when there is one.

#### Scenario: SRT subtitles
- **WHEN** a client asks for an SRT track's WebVTT on a session started at 600 s
- **THEN** it receives WebVTT whose cues are shifted so they match the session's timeline

#### Scenario: Seeking with subtitles on
- **WHEN** a person seeks five times in a film with embedded subtitles shown
- **THEN** the server reads the film for the subtitles once, and each new session gets them re-timed without reading it again

### Requirement: Hardware acceleration
On start, the server SHALL detect which H.264 and HEVC encoders work (hardware first: VideoToolbox, NVENC, Quick Sync; then software) and use the best one, unless `hardware_acceleration` is `none`. Admins SHALL see the chosen encoders and active sessions at `GET /api/v1/system/transcoding`.

#### Scenario: Mac server
- **WHEN** the server starts on a Mac with VideoToolbox
- **THEN** H.264 and HEVC transcodes use VideoToolbox

### Requirement: Preferred audio language
When a playback request names no audio track, the server SHALL pick:
1. the first audio track in the user's `audio_language`, where the ISO 639-2 bibliographic and terminology codes count as the same language (for example `fre` and `fra`);
2. otherwise the default track;
3. otherwise the first track.

A track named in the request SHALL always win.

#### Scenario: French audio preferred
- **WHEN** a user preferring `fre` plays a file whose default track is English and which has a `fra` track
- **THEN** the session plays the `fra` track

### Requirement: Files on network shares
Files in share folders SHALL support everything local files do: direct streaming with byte ranges, transcoding and remuxing, preview thumbnails, media information, intro detection, and subtitle search by file hash.

Media tools SHALL read share files through an address that:
- only answers on the server's own loopback interface;
- needs a token that expires within a day and is bound to one file;
- serves byte ranges from the share.

The share's credentials SHALL never be passed to those tools or written to their command lines or logs.

#### Scenario: Seek in a movie on a share
- **WHEN** a player requests `Range: bytes=1000-1999` of a movie file on a share folder
- **THEN** the server responds `206` with exactly those 1000 bytes, as for a local file

#### Scenario: Transcode from a share
- **WHEN** a browser that can't play HEVC plays an HEVC movie stored on a share
- **THEN** it plays transcoded, as it would from a local folder

#### Scenario: Token from outside
- **WHEN** a request for a share file's loopback address comes from another machine, or carries an expired token
- **THEN** the server refuses it

### Requirement: Finished streams survive a restart
When a session's conversion has finished successfully, the server SHALL keep the session across a stop, an update or a crash, and serve it at the same addresses once it runs again, until it has been idle as long as any finished session may be. A conversion cut short by the stop SHALL be deleted, and its session SHALL answer `404`. What the server keeps about a session SHALL NOT be served.

#### Scenario: An update during an episode
- **WHEN** the server restarts while a device plays an episode whose conversion was finished
- **THEN** the episode plays on from the same stream, with no new session

#### Scenario: Still converting
- **WHEN** the server restarts while a film is being converted
- **THEN** its session answers `404`, and the player opens a new one where it was

### Requirement: Subtitles around the position come first
A request for an embedded text track MAY give the position in the file (`at`). When the track hasn't been read yet, the server SHALL answer with the cues of the minutes around it and the header `x-lithium-partial: 1`, while the whole track is read; the player SHALL then ask for the whole. Without `at`, the whole track SHALL be answered, as before.

#### Scenario: A film on a slow NAS
- **WHEN** a person starts a film with embedded subtitles never shown before
- **THEN** the lines of the next minutes show without waiting for the whole file to be read, and the others follow

### Requirement: The next episode's subtitles are ready
When an episode's embedded track is shown, the server SHALL read the same track (language, forced or not) of the next episode in the background.

#### Scenario: The next episode
- **WHEN** an episode plays with subtitles
- **THEN** the next episode's are ready when it starts

### Requirement: A track's timing doesn't wait for its text
A track's timing SHALL be answered, set and reset without reading its text.

#### Scenario: Timing on a slow NAS
- **WHEN** a player asks for the timing of a track never read before
- **THEN** it is answered at once

### Requirement: Waits on a lost stream are logged
A wait reported for a session the server doesn't have SHALL answer `404` and still be logged as a warning, with its times and position only, at most one line a second.

#### Scenario: A spinner after a restart
- **WHEN** a player waited because the server had restarted, and reports it
- **THEN** the Logs page shows the wait

### Requirement: A network share that goes away is waited for
While a file on a network share is read, for a player or a conversion, the server SHALL connect again when the share's connection is lost, and SHALL go on from the same byte, for up to 3 minutes.

#### Scenario: The NAS restarts under a film
- **WHEN** the connection to the NAS drops for a few seconds while a film is converted
- **THEN** the conversion goes on where it was, and no part of the film is missing

### Requirement: A conversion cut short isn't the film's end
When a conversion stops because its file can't be read any more, its playlist SHALL stay without an end, and the stream SHALL NOT be kept as a finished one.

#### Scenario: The NAS stays away
- **WHEN** the file can't be read any more in the middle of a film
- **THEN** the player plays what was converted and opens the stream again where it stopped, instead of showing the film as finished

### Requirement: A film starts where it was asked to
A converted film SHALL start at the position asked, however long its first picture takes to come.

#### Scenario: A disk waking up
- **WHEN** the first picture takes longer than 3 seconds
- **THEN** the film starts at its beginning, not where the conversion got to

### Requirement: A cap holds the picture and the sound together
At a bitrate cap of 2 Mb/s or less, a converted film's sound SHALL be stereo at a rate that leaves the picture its share, and picture and sound together SHALL fit in the cap. The lowest choice SHALL be 0.5 Mb/s.

#### Scenario: A 5.1 film at 1 Mb/s
- **WHEN** a film with 5.1 sound is asked for at 1 Mb/s
- **THEN** its picture and its sound together stay below 1 Mb/s

### Requirement: The quality goes to what the connection carries
When the person left the quality on Auto and the connection can't keep up, the player SHALL choose the best quality the measured speed carries with room to spare, or the lowest when none fits; one step down when the speed is unknown.

#### Scenario: A 1 Mb/s line
- **WHEN** an 8 Mb/s film is played over a 1 Mb/s connection
- **THEN** within a minute it plays without stopping, from where it was asked to start
