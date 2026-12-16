## ADDED Requirements

### Requirement: The equalizer on iPhone and iPad
On an iPhone or iPad the server SHALL convert songs through the person's equalizer, the next song made ready included, so it applies with the screen locked. A change SHALL be heard on the playing song from where it was. With no curve, the equalizer SHALL NOT cause a conversion. A song kept on the device SHALL play without it, and its details SHALL say so.

#### Scenario: A preset picked while a song plays
- **WHEN** the person picks another preset on an iPhone
- **THEN** the song goes on from the same place through it, and so does the next one

#### Scenario: Off
- **WHEN** the equalizer and volume leveling are off
- **THEN** an MP3 plays as its original file
