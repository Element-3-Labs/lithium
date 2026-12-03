## ADDED Requirements

### Requirement: One thing plays at a time
The app SHALL never play two songs or videos at once, except during a crossfade between the song fading out and the one taking over: whenever one starts, every other one SHALL pause. Songs kept ready in memory SHALL play only when their player starts them, and the media keys SHALL stay answered between two songs.

#### Scenario: Skipping quickly with the media keys
- **WHEN** the person presses Next several times quickly in the desktop app
- **THEN** only the last song plays; no song left behind starts again

#### Scenario: Something starts a song left behind
- **WHEN** the system starts a song kept in memory that no player owns
- **THEN** it pauses at once and the current song plays on
