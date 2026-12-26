## ADDED Requirements

### Requirement: The iPhone app reads converted video ahead
The iPhone app SHALL play converted (HLS) video through the same read-ahead cache as the Apple TV: up to 10 minutes past the position (at most 1 GB), removed when the player closes, and the server's URL directly if the cache can't start.

#### Scenario: Playing a converted film on the iPhone
- **WHEN** a converted film plays in the iPhone app
- **THEN** its segments come through the cache on 127.0.0.1, which holds up to 10 minutes ahead
