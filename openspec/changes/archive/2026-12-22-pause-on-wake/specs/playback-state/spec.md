## ADDED Requirements

### Requirement: Paused when the computer wakes
When the computer running the app (the desktop app or a browser) wakes from sleep, the app SHALL pause every song and video playing, and for 10 seconds SHALL keep anything from starting that the person didn't start with a click or a key.

#### Scenario: A song played into sleep
- **WHEN** a song plays, the computer sleeps, then wakes
- **THEN** the song is paused, and Play from the person plays it again

#### Scenario: Headphones reconnect on waking
- **WHEN** something asks the song to play within 10 seconds of waking, without a click or a key
- **THEN** it stays paused

#### Scenario: A film played into sleep
- **WHEN** a film plays, the computer sleeps, then wakes
- **THEN** the film is paused
