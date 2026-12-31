## MODIFIED Requirements

### Requirement: Apple TV full-screen player without a cover
On music without a cover, the Apple TV's full-screen player SHALL show the same caged logo, smoke, flashes and colours as the web's, with the server's own logo when it has one, moving only while the music plays and still under Reduce Motion.

#### Scenario: A song without a cover
- **WHEN** a song without a cover plays full screen on the Apple TV
- **THEN** the logo drifts in the cover's place over the smoke, and stops when the song is paused

### Requirement: Apple TV full-screen player animation choice
The Apple TV's full-screen music player SHALL offer the web's animation choice at the bottom left of the cover, dim until it has focus and remembered on that Apple TV, with the web's options for each animation and their defaults ("React to the music": the covers pulse, the drums throw the logo at the walls, with lights as strong as the song is there; none for the queue). With "Queue", the web's list SHALL take the cover's square: the remote moves through it, select plays a song or pauses the playing one, and holding select opens the song's menu.

#### Scenario: Chosen with the remote
- **WHEN** someone moves focus to the choice, presses select and picks "Caged logo"
- **THEN** the caged logo replaces the cover

#### Scenario: The queue on the Apple TV
- **WHEN** someone picks "Queue", moves to a song of the list and presses select
- **THEN** that song plays, the songs before it stay in the queue, and the list slides to it
