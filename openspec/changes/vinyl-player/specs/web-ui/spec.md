## ADDED Requirements

### Requirement: Vinyl in the full-screen player
The full-screen music player's animation choice SHALL offer "Vinyl": the cover as the round label of a record, with a small hole in its middle, and the record's grooves over the whole screen behind the player, in place of the blurred cover. The names, the seekbar and the controls SHALL be and stay as with "Covers", and SHALL stay readable. The label and the light on the grooves SHALL turn together while the music plays, gather speed and slow down, and nothing SHALL run while it is paused. The light SHALL be in the album's colour, Lithium's orange without any or with the artwork's colours turned off. A tonearm from the upper left, its head on the grooves at the label's upper right, SHALL go from the outer grooves to the label as the song plays, never over the label; for another place in the song or another song it SHALL lift and swing there. For music without a known end it SHALL stay at the start. Its one option, "Tonearm", on by default and remembered on the device, SHALL show or hide it; it SHALL also be hidden while the lyrics are open. Music without a cover SHALL have the server's logo, or Lithium's, on the label. A sideways swipe on the cover SHALL skip, as with "Covers". Under reduced motion nothing SHALL turn, and the arm SHALL be at once where it goes. The choice SHALL be remembered on the device.

#### Scenario: Chosen
- **WHEN** someone picks "Vinyl" and a song plays
- **THEN** the cover is a round label turning on a record which fills the screen, and the controls are where they were

#### Scenario: The next song
- **WHEN** another song begins
- **THEN** the tonearm lifts and swings back to the outer grooves, and the label is that song's cover

#### Scenario: Seeking
- **WHEN** someone moves the seekbar near the end
- **THEN** the tonearm swings close to the label

#### Scenario: Without the tonearm
- **WHEN** someone turns "Tonearm" off
- **THEN** it goes, and stays away after the app restarts

#### Scenario: Paused
- **WHEN** the song is paused
- **THEN** the record slows to a stop within about a second, and the arm stays on it
