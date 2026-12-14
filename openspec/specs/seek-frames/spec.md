# seek-frames Specification

## Purpose
TBD - created by archiving change seek-frames. Update Purpose after archive.

## Requirements

### Requirement: Frames are made on demand and never stored
`GET /api/v1/files/{id}/frame?t=<seconds>` SHALL return the frame at or just before `t` of a file the user may see, as a JPEG 320 pixels wide, decoding only the keyframe at or before `t`. The server SHALL write nothing for it, and SHALL mark the response cacheable by the client only. At most two frames SHALL be made at once server-wide, and FFmpeg SHALL stop when the request is dropped.

#### Scenario: A frame
- **WHEN** a client asks for `t=12` of a file it may see
- **THEN** it gets a 320 px wide JPEG with a private cache header, and no file appears on the server

#### Scenario: No picture there
- **WHEN** `t` is past the end of the file
- **THEN** the server answers 404

#### Scenario: Not allowed
- **WHEN** a user without access to the file's library, or no user, asks
- **THEN** the server answers 404 or 401, and runs no FFmpeg

### Requirement: The scrubber shows the frame
The web and Apple TV players SHALL show, above the scrubber, the frame for the hovered or focused time with the time under it, asking for it once the time has rested 150 ms, at the time snapped down to 10 s within the file. The last frame SHALL stay until the next has loaded. A downloaded copy or audio SHALL show the time only.

#### Scenario: Hover the seek bar
- **WHEN** the pointer rests over the seek bar at 12:34
- **THEN** the bubble shows the frame near 12:30 and "12:34"

#### Scenario: A quick sweep
- **WHEN** the pointer sweeps across the bar without resting
- **THEN** only the frame where it rests is asked for
