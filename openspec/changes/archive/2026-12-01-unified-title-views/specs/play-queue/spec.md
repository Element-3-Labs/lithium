## ADDED Requirements

### Requirement: Previews in the queue
A Discover track's 30-second preview SHALL be a queue entry like a song: it plays in the bar along the bottom, straight from the store with no server session or progress, tagged "Preview" in the bar and the panel; when it ends the queue goes on. "Go to album" on a preview SHALL open its Discover album. Saved queues SHALL keep their previews.

#### Scenario: Mixed queue
- **WHEN** a queue holds a library song, then a preview, then a video
- **THEN** the song plays in the bar, then the preview in the bar, then the video full screen
