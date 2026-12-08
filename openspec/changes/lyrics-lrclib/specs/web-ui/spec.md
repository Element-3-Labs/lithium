## ADDED Requirements

### Requirement: Lyrics on demand in the full player
The full-screen player SHALL show a Lyrics icon button for every library song. Opening the Lyrics panel SHALL show the song's lyrics; when it has none, the panel SHALL say it is looking for them, ask the server to fetch them, then show them, or say that none were found or that the lookup failed. While the panel stays open, each next song SHALL be handled the same way.

#### Scenario: Lyrics downloaded on open
- **WHEN** someone opens the Lyrics panel on a song without lyrics that LRCLIB knows
- **THEN** the panel shows "Looking for lyrics…", then the synced lines

#### Scenario: None found
- **WHEN** LRCLIB doesn't know the song
- **THEN** the panel says no lyrics were found for it
