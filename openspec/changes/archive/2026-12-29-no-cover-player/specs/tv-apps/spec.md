## ADDED Requirements

### Requirement: Apple TV full-screen player without a cover
On music without a cover, the Apple TV's full-screen player SHALL show the same bouncing logo, smoke, flashes and colours as the web's, with the server's own logo when it has one, moving only while the music plays and still under Reduce Motion.

#### Scenario: A song without a cover
- **WHEN** a song without a cover plays full screen on the Apple TV
- **THEN** the logo bounces in the cover's place over the smoke, and stops when the song is paused

### Requirement: Apple TV full-screen player animation choice
The Apple TV's full-screen music player SHALL offer the web's animation choice at the bottom left of the cover, dim until it has focus and remembered on that Apple TV, with the web's options for each animation ("React to the music": the covers pulse, the logo bounces on the beat).

#### Scenario: Chosen with the remote
- **WHEN** someone moves focus to the choice, presses select and picks "DVD-like logo"
- **THEN** the bouncing logo replaces the cover

## MODIFIED Requirements

### Requirement: Apple TV full-screen player matches the web's
The full-screen player's buttons SHALL be in the web's order: the queue's buttons (Shuffle, Repeat, Queue), Your other apps (when the person has another app open), Play on…, Sleep timer, Lyrics, About this song. Lyrics SHALL be offered for every library song; opened for a song without lyrics, they SHALL be fetched through the server, saying "Looking for lyrics…", then "No lyrics found for this song." or "Lyrics can’t be fetched right now." when none come. The lyrics and these messages SHALL take a square of the cover's size, the messages centred in it.

#### Scenario: Lyrics fetched on demand
- **WHEN** the person opens Lyrics on a song with none stored
- **THEN** "Looking for lyrics…" shows, then the lyrics from LRCLIB, or "No lyrics found for this song."
