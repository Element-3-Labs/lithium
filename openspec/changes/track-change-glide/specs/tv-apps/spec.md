## ADDED Requirements

### Requirement: The seekbar glides on the TV apps
The TV apps SHALL have the web's glide of the seekbar to another song, the Apple TV in its music bar and its full-screen player, with the line of "Audio spectrum". With "Vinyl" on screen, the Apple TV SHALL also have the web's sound of a record that stops and starts; a song the server converts, or one under Reduce Motion, SHALL pause and play at once.

#### Scenario: On the Apple TV
- **WHEN** someone presses Next track
- **THEN** the handle slides to the start in 0.3 s

#### Scenario: Paused on the record
- **WHEN** someone pauses a song with "Vinyl" on screen
- **THEN** the button shows Play at once, the song's pitch falls to nothing with the record, and Play goes on from there
