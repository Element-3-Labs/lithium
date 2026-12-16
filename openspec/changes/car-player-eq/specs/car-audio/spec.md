## ADDED Requirements

### Requirement: More on the car's player
The car's player SHALL have Repeat (off, the queue, the song) and Favorites, each showing its state, the list of what comes next, and the playing artist's albums. A button that doesn't apply to what plays SHALL be absent. CarPlay's player SHALL also list the equalizer's choices: Off, Genre presets and every preset, the one the song plays with marked.

#### Scenario: A song from Up Next
- **WHEN** the driver picks a song from Up Next
- **THEN** it plays and the player shows again

#### Scenario: A preset
- **WHEN** the driver picks a preset
- **THEN** the playing song goes on through it; a music style of the person's that decides this song's sound takes the preset, else all music does

### Requirement: The state shown is the playing song's
The lock screen and CarPlay SHALL show music as playing while it plays, whatever is loaded ahead.

#### Scenario: Paused once, then the next song
- **WHEN** the person pauses, plays on, and the next song starts
- **THEN** the car still shows Pause
