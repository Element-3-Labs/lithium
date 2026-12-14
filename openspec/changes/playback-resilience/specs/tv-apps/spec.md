## ADDED Requirements

### Requirement: Apple TV playback that recovers by itself
The Apple TV player SHALL load up to 10 minutes ahead, keep a paused session alive, recover from an error or a stall over 15 s by checking the server and reopening at the position with a growing delay, showing "Reconnecting…" meanwhile and an error only after 5 minutes. Progress the server couldn't take SHALL be queued and sent once it answers.

#### Scenario: The server restarts mid-play
- **WHEN** the server is down for a minute while a film plays on the Apple TV
- **THEN** playback goes on at the same position once it is back, and the progress made is saved
