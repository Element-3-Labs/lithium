## ADDED Requirements

### Requirement: Vinyl in the full-screen player
The full-screen music player's animation choice SHALL offer "Vinyl": the cover as the round label of a record, with a small hole in its middle and a turntable's metal pin through it, which stays still, and the record's grooves over the whole screen behind the player, in place of the blurred cover. The names, the seekbar and the controls SHALL be and stay as with "Covers", and SHALL stay readable. The label and the light on the grooves SHALL turn together while the music plays, gather speed and slow down, and nothing SHALL run while it is paused. The light SHALL be in the album's colour, Lithium's orange without any or with the artwork's colours turned off. Fine noise, as dust, SHALL lie on the grooves and turn with them. It SHALL have no option. Music without a cover SHALL have the server's logo, or Lithium's, on the label. A sideways swipe on the cover SHALL skip, as with "Covers". Under reduced motion nothing SHALL turn. The choice SHALL be remembered on the device.

#### Scenario: Chosen
- **WHEN** someone picks "Vinyl" and a song plays
- **THEN** the cover is a round label turning on a record which fills the screen, and the controls are where they were

#### Scenario: The next song
- **WHEN** another song begins
- **THEN** the label is that song's cover, and the record goes on turning

#### Scenario: Paused
- **WHEN** the song is paused
- **THEN** the record slows to a stop within about a second
