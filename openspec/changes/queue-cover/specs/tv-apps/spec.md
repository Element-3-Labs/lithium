## MODIFIED Requirements

### Requirement: Apple TV full-screen player animation choice
The Apple TV's full-screen music player SHALL offer the web's animation choice at the bottom left of the cover, dim until it has focus and remembered on that Apple TV, with the web's options for each animation ("React to the music": the covers pulse, the logo bounces on the beat; none for the queue). With "Queue", the web's list SHALL take the cover's square: the remote moves through it, select plays a song or pauses the playing one, and holding select opens the song's menu.

#### Scenario: Chosen with the remote
- **WHEN** someone moves focus to the choice, presses select and picks "DVD-like logo"
- **THEN** the bouncing logo replaces the cover

#### Scenario: The queue on the Apple TV
- **WHEN** someone picks "Queue", moves to a song of the list and presses select
- **THEN** that song plays, the songs before it stay in the queue, and the list slides to it
