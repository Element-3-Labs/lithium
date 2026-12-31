## ADDED Requirements

### Requirement: The seekbar glides to another song
When the music goes on to another song, the seekbar and its handle SHALL move from where they were to the new song's place in 0.3 s, eased in and out, in the full-screen player, the music bar and the tray's player. The line of "Audio spectrum" SHALL end at the handle in every frame of it. The handle SHALL go where a person puts it at once, and under reduced motion there SHALL be no glide.

#### Scenario: Next track
- **WHEN** a song is at two thirds and someone presses Next
- **THEN** the handle slides back to the start in 0.3 s, the spectrum's line with it

### Requirement: The record is heard to stop and start
While "Vinyl" shows in the full-screen player, pausing the song SHALL slow its sound down with the record until it is silent, in about a second, and playing SHALL let it gather speed again from there. The Play and Pause button SHALL answer at once. A song that begins SHALL begin at its own speed. Where the sound can't be worked on (a song converted for the iPhone app or Safari, a page over plain HTTP, an old browser), with another animation, with the player closed, or under reduced motion, the song SHALL pause and play at once.

#### Scenario: Paused
- **WHEN** someone pauses the song with "Vinyl" on screen
- **THEN** the button shows Play at once, and the song's pitch falls to nothing as the record stops

#### Scenario: Played again while it slows down
- **WHEN** someone presses Play before the record has stopped
- **THEN** the song gathers speed from where it is
