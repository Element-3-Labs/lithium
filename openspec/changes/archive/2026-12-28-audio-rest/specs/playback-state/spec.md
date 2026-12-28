## ADDED Requirements

### Requirement: Sound after a long silence
While nothing plays, the web UI SHALL let its audio output sleep within a minute, and SHALL wake it when a song or a video starts, so music is heard however long the app stayed hidden or silent before.

#### Scenario: The window hidden for hours
- **WHEN** music through the equalizer or "React to the music" is paused, the window stays hidden until the system freezes its page, then the person comes back and presses Play
- **THEN** the song is heard

#### Scenario: Nothing plays
- **WHEN** the last song is paused and no key is pressed for a minute
- **THEN** no audio context of the page is running

#### Scenario: Between two songs
- **WHEN** a song ends and the next one of the queue starts
- **THEN** the audio output stays awake
