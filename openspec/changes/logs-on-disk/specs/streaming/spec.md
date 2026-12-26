## ADDED Requirements

### Requirement: Players report their waits
Every video player (web, desktop, Tizen, webOS, Xbox, iPhone app, Apple TV, Android TV) SHALL report each time it had to wait for data once playing, and each start or seek that took over a second, to `POST /api/v1/playback/{session}/waits`, with the kind (start, seek, stall), how long it waited, the position, how many seconds were loaded ahead when it began, and whether the stream was reopened. The session id SHALL authorize it. The server SHALL log a stall as a warning and a start or seek as an info line, with the session's file, person, method and the address the device reached it by.

#### Scenario: A stall leaves a line
- **WHEN** a film playing in a browser runs out of data for 5 seconds and then plays on
- **THEN** the server logs a warning that names the session's file, the wait of about 5 seconds, its position and what was loaded ahead

#### Scenario: Unknown session
- **WHEN** a wait is reported for a session the server doesn't have
- **THEN** the server answers 404 and logs nothing

### Requirement: Slow share reads are logged
The server SHALL log a warning, with the share's host, the file and the time taken, whenever opening a share file or reading a piece of one takes over 2 seconds.

#### Scenario: A NAS slow to answer
- **WHEN** a piece of a film on a network share takes 5 seconds to come while it plays
- **THEN** the server logs a warning naming the share's host, the file and the 5 seconds
