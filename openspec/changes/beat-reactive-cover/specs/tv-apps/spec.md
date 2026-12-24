## ADDED Requirements

### Requirement: Apple TV full-screen player membrane cover
The Apple TV full-screen music player SHALL offer the same "React to the music" option as the web full player, as a toggle at the bottom right of the cover that the remote can reach. The toggle SHALL be dim until it has focus. It SHALL be off by default and remembered on the Apple TV. When it is on, the cover SHALL move with the bass in the same way as on the web, and playback SHALL be unchanged. A song the Apple TV streams as a conversion (HLS) SHALL leave the cover still.

#### Scenario: Turning it on with the remote
- **WHEN** someone moves focus to the toggle on the cover and presses select while a song plays
- **THEN** the cover starts to pulse with the bass, and the song plays on unchanged

#### Scenario: A converted song
- **WHEN** the toggle is on and the playing song is streamed as a conversion
- **THEN** the cover stays at its normal size
