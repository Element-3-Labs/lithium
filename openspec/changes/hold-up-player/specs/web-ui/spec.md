## ADDED Requirements

### Requirement: Holding Up opens the full-screen music player
While a song plays in the music bar, holding Up on a keyboard or remote for half a second SHALL open the full-screen player, wherever the focus is outside a dialog. A short Up SHALL move focus as usual. Up's key repeats while it is held SHALL not move focus, and the full player SHALL open once per hold. Without a song in the bar (nothing playing, a preview, a radio, a video), holding Up SHALL keep moving focus up.

#### Scenario: Holding Up on a page
- **WHEN** a song plays and the person holds Up on an album page
- **THEN** the full-screen player opens, once

#### Scenario: A short Up
- **WHEN** a song plays and the person presses Up briefly
- **THEN** focus moves up and the full player stays closed

#### Scenario: Nothing playing
- **WHEN** no song is in the bar and the person holds Up
- **THEN** focus keeps moving up
