## ADDED Requirements

### Requirement: A stream that stops loading opens again
While a converted (HLS) stream plays, the player SHALL watch how much of it is loaded. When nothing more has loaded for 20 seconds while more remains to load, the player SHALL open the stream again from where it is playing, without waiting for what is buffered to run out. A file played directly SHALL NOT be watched this way.

#### Scenario: A segment request is lost
- **WHEN** a film plays converted and its next segment requests never get an answer
- **THEN** within about 20 seconds the player starts a new playback session at the current position, and the film plays on

#### Scenario: Paused, or fully loaded
- **WHEN** the film is paused, or everything up to its end is already loaded
- **THEN** the player opens nothing again
