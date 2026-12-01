## ADDED Requirements

### Requirement: Only the played file
A download started to stream one file (see `streaming-library`) SHALL fetch only that file's pieces (and the pieces it shares with its neighbours), not the rest of the torrent, until a person asks for the whole of it (Keep a copy). Once the torrent's metadata is known the other files SHALL be skipped; playing another file of the same download SHALL add that file.

#### Scenario: One episode of a season pack
- **WHEN** someone plays episode 3 of a show whose only release is a 10-episode season pack
- **THEN** only episode 3's file is fetched, and the other nine stay at 0%

#### Scenario: Next episode from the same pack
- **WHEN** they then play episode 4 from the same pack
- **THEN** the same download is reused and episode 4's file is added to what is fetched
