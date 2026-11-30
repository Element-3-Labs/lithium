## MODIFIED Requirements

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
