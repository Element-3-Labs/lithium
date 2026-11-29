# torrent-streaming Specification

## Purpose
TBD - created by archiving change add-torrent-streaming. Update Purpose after archive.

## Requirements

### Requirement: Play a download while it downloads
Admins SHALL start playback of a download's video file with `POST /api/v1/downloads/{id}/playback`. The request takes the same capabilities, start position, tracks and bitrate cap as library playback. The server SHALL read the file through the torrent engine's streaming reader, which fetches the pieces around the read position first, and SHALL choose between direct play, remux and transcode as for library files.

#### Scenario: Start before the download finishes
- **WHEN** an admin plays a video that is 30% downloaded
- **THEN** a playback session starts, and the pieces at the playback position are fetched first

#### Scenario: No metadata yet
- **WHEN** an admin plays a magnet download that has no metadata yet
- **THEN** the server responds `409`, saying it is still looking for peers

### Requirement: Download files
`GET /api/v1/downloads/{id}/files` SHALL list the download's files with their index, name, size and whether each is a playable video.

#### Scenario: Season pack
- **WHEN** an admin lists the files of a season pack
- **THEN** each episode file is listed, and only the videos are marked playable

### Requirement: Seeking
Range requests on a torrent stream SHALL be served from the requested offset. Seeking SHALL move piece priority to the new position.

#### Scenario: Seek ahead
- **WHEN** the player requests bytes far ahead of what has downloaded
- **THEN** those pieces are requested first, and the response starts at the requested offset

### Requirement: Loopback only
The stream server that FFmpeg reads SHALL listen only on the loopback interface, behind an unguessable path.

#### Scenario: Wrong secret
- **WHEN** a request to the stream server has the wrong secret
- **THEN** it gets `404`
