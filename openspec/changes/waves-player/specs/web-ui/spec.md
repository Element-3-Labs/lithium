## ADDED Requirements

### Requirement: Waves behind the full-screen player
The full-screen music player's animation choice SHALL offer "Waves": a dark sea of dots, flown over, in place of the blurred cover. What the cover's square shows, the names, the seekbar and the controls SHALL be and stay as with "Covers", with the same option. The sea SHALL follow the music: each bass drum raises a ridge which rolls away to the horizon, each snare sends a wave of bigger, brighter dots, and the other sounds stir the water; a held sound alone SHALL raise neither. The flight SHALL be slow over calm music and fast over quick music, changing gradually. The colours SHALL be the album's in front and the complementary ones at the horizon, Lithium's orange and blue without any, without a cover, or with the artwork's colours turned off; they SHALL turn gradually into the next song's. The sea SHALL be darker behind the names and controls, so that they stay readable, and the picture as a whole SHALL NOT flash. Paused, it SHALL come to rest and nothing more be drawn; under reduced motion it SHALL be a still picture. Where the sound can't be heard, the sea SHALL be calm. Where it can't be drawn, or only without a graphics card, the choice SHALL NOT be listed, and the blurred cover SHALL show if it was chosen. The choice SHALL be remembered on the device.

#### Scenario: Chosen
- **WHEN** someone picks "Waves" and a song plays
- **THEN** the sea moves with the music behind the player, and the cover and controls are where they were

#### Scenario: Paused
- **WHEN** the song is paused
- **THEN** the sea comes to rest within some seconds, then nothing is drawn any more

#### Scenario: The next song
- **WHEN** another song begins
- **THEN** the flight goes on, and its colours turn into that song's

#### Scenario: No 3D
- **WHEN** the browser can't draw it and "Waves" was chosen before
- **THEN** the blurred cover shows, and the menu doesn't list "Waves"
