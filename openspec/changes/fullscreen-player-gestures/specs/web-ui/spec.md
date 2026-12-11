## ADDED Requirements

### Requirement: Full-screen player gestures
On touch screens, the full-screen music player SHALL follow the finger: a drag down from its top row, cover or title SHALL move the player with the finger and close it when released past a quarter of the screen or with a downward flick, otherwise spring back; a sideways drag on the cover SHALL move it with the finger, revealing the next or previous song's cover, and play that song when released past a quarter of the cover or with a flick, otherwise snap back. With no song in that direction, the cover SHALL resist. A drag SHALL commit to one axis after a few pixels. Under reduced motion, releases SHALL settle without sliding. Every gesture SHALL keep its button, and the player SHALL stay usable by keyboard and D-pad.

#### Scenario: Dragging down past the threshold
- **WHEN** someone drags the player down by more than a quarter of the screen and lets go
- **THEN** it closes and the page under it shows

#### Scenario: A short drag down
- **WHEN** someone drags the player down a little and lets go slowly
- **THEN** it springs back and stays open

#### Scenario: Dragging the cover sideways
- **WHEN** someone drags the cover to the left past a quarter of its width and lets go
- **THEN** the next song's cover slides in and the next song plays

#### Scenario: A short sideways drag
- **WHEN** someone drags the cover a little to the side and lets go slowly
- **THEN** the cover snaps back and the same song plays on

### Requirement: Full-screen player lyrics and landscape
While its lyrics are open, the full-screen music player SHALL show them in place of the cover. On a phone held sideways, it SHALL show the cover beside the names and controls, all within the screen and clear of its safe areas.

#### Scenario: Lyrics open
- **WHEN** someone opens the lyrics in the full-screen player
- **THEN** the cover hides and the lyrics take its place

#### Scenario: A phone held sideways
- **WHEN** the full-screen player shows on a phone in landscape
- **THEN** the cover is on the left, the names and controls on the right, and nothing is cut off or overlaps
