## ADDED Requirements

### Requirement: Music equalizer
The client SHALL play music through the person's equalizer, kept in their account: ten bands and a preamp, a preset for all music (built-in, their own, or a custom curve), and rules by music style. A song SHALL play with the preset of the first rule whose genre matches one of its genres (the same genre, or its words within one); else, when "Use the genre presets" is on, with the built-in preset of its main genre that has one; else with the preset for all music. Off, music SHALL play unchanged.

#### Scenario: A style's preset
- **WHEN** the equalizer is on with Rock for all music and a rule "Hip hop → Bass boost", and a song tagged "Hip-Hop" plays
- **THEN** it plays with Bass boost; a song tagged "Jazz" plays with Rock

#### Scenario: The genre presets
- **WHEN** "Use the genre presets" is on, with Jazz for all music and no style of the person's own for rock, and a song tagged "Hard Rock" plays
- **THEN** it plays with the built-in Rock preset; a song tagged "Ambient" (no preset of its own) plays with Jazz

### Requirement: Genres from the files
The server SHALL read each music track's genre tag (several separated by ";", "/" or ","), in the background for existing tracks and for each new one, and an album without genres SHALL take its tracks' most common ones.

#### Scenario: A tagged track
- **WHEN** a track tagged "Electronic; House" is scanned
- **THEN** its genres become Electronic and House, and so do its album's if it had none

### Requirement: Genres for all music
Every music track, album and artist SHALL have genres from the best source available: the files' own tags; MusicBrainz's curated genres for matched artists and albums (else their most voted tags), from a full lookup in the background; and, for an item still without any, its parent's (a track its album's, else its artist's; an album its artist's) or its children's most common ones (an album its tracks', an artist its albums'). Songs being played or coming up in a queue SHALL be read first. A library whose music is being worked on SHALL show its spinner, and lose it when done.

#### Scenario: A song without a tag
- **WHEN** "Minor Thing" has no genre tag and its artist Red Hot Chili Peppers has MusicBrainz genres (rock, funk rock)
- **THEN** the song shows those genres, and the equalizer's genre presets play it with Rock

