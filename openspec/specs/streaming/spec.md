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
