# preview-thumbnails Specification

## Purpose
TBD - created by archiving change trickplay-thumbnails. Update Purpose after archive.

## Requirements

### Requirement: Thumbnails are made in the background
The server SHALL make seek preview thumbnails for every video file in movie and show libraries, one file at a time, in the background. A file gets one frame every 10 seconds, scaled to 320 pixels wide and packed in 10×10 JPEG sheets. The work SHALL start at startup and after each finished library scan. It SHALL wait while anything plays (a conversion session, or a direct stream in the last minute), and SHALL stop a running job when playback starts and redo that file later. A file whose thumbnails fail SHALL be recorded as failed and not retried until it changes.

#### Scenario: A scan adds a film
- **WHEN** a library scan finishes with a new film
- **THEN** the server makes its thumbnail sheets without any client asking

#### Scenario: A file cannot be decoded
- **WHEN** FFmpeg fails on a file
- **THEN** the file is marked failed, and the worker moves on to the next file

#### Scenario: Someone starts watching
- **WHEN** a person starts a film while thumbnails are being made from the same disk
- **THEN** FFmpeg is stopped within seconds, and the work resumes once nothing has played for a minute

### Requirement: Clients read the thumbnail layout and sheets
`GET /api/v1/files/{id}/thumbnails` SHALL return `interval`, `width`, `height`, `columns`, `rows`, `count` and the sheet URLs for a file the user may see. Until the thumbnails exist it SHALL answer 404 and move that file to the front of the work queue. `GET /api/v1/files/{id}/thumbnails/{n}` SHALL serve sheet `n` as `image/jpeg`, with a private cache header. Files the user may not see SHALL answer 404.

#### Scenario: Thumbnails ready
- **WHEN** a client asks for a file's thumbnails after they are made
- **THEN** it gets the layout and can load each sheet

#### Scenario: Not made yet
- **WHEN** a client asks for a file with no thumbnails yet
- **THEN** it gets 404, and that file is made next

### Requirement: Thumbnails go away with their file
When a media file row is deleted (removed or changed file), its thumbnail record and sheets SHALL be deleted.

#### Scenario: File removed
- **WHEN** a scan drops a file
- **THEN** its thumbnails folder is gone after the next worker pass

### Requirement: The scrubber shows the frame
The web player SHALL show the thumbnail for the hovered or focused time above the scrubber when the file has thumbnails, and only the time otherwise.

#### Scenario: Hover the seek bar
- **WHEN** the pointer is over the seek bar at 12:34 of a file with thumbnails
- **THEN** the tooltip shows the frame near 12:30 and "12:34"
