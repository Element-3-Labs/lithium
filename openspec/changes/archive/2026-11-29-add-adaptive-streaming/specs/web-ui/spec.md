# Spec Delta

## MODIFIED Requirements

### Requirement: Browse and play
Users SHALL browse a library they can see as a grid of posters with search, open an item to see its artwork, overview, year, children (seasons, episodes, albums, tracks) and watched state, and play any file in the browser: the player SHALL send the browser's capabilities, play the server's decision (direct, or HLS for direct stream and transcode), resume from the saved position and report progress while playing. The player SHALL offer audio track, subtitle and quality choices, and SHALL show the server's message when playback cannot start.

#### Scenario: Resume in the browser
- **WHEN** a user starts a movie they stopped at 20 minutes
- **THEN** playback starts at 20 minutes, and the position keeps being saved while it plays

#### Scenario: Sound for every file
- **WHEN** a user plays an MKV whose audio is Dolby Digital in Chrome
- **THEN** the movie plays with sound
