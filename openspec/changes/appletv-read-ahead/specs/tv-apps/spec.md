## ADDED Requirements

### Requirement: Apple TV reads converted streams ahead
The Apple TV player SHALL play converted (HLS) streams through a read-ahead cache on the device that loads the stream's segments in order up to 10 minutes past what the player asks for (at most 1 GB), serves a held segment at once, fetches a missing one from the server, retries failed fetches with growing waits, deletes segments more than a minute behind, and removes its files when the player closes. If the cache can't start, the player SHALL read from the server directly.

#### Scenario: A pause on the server's side
- **WHEN** a film converted by the server plays on the Apple TV for a few minutes, then the server stops sending data for 2 minutes
- **THEN** playback goes on without a spinner from what the cache holds, and the cache catches up once data comes again

#### Scenario: Closing the player
- **WHEN** the person closes the player
- **THEN** the cache's files for that session are deleted

### Requirement: Android TV loads 10 minutes ahead
The Android TV player SHALL load up to 10 minutes ahead within 200 MB of memory.

#### Scenario: A long film
- **WHEN** a film plays on Android TV on a connection faster than its bitrate
- **THEN** the player holds more than the former 60 seconds ahead, up to 10 minutes or 200 MB
