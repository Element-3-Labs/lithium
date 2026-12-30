## ADDED Requirements

### Requirement: Night drive in the full-screen player
The full-screen music player's animation choice SHALL offer "Night drive": behind the whole player, a car seen from behind on an endless road of three lanes, which goes away in the middle of the cover's square; the names, the seekbar and the controls SHALL stay where they are with "Covers", and readable. The road SHALL be made as the song plays, turn softly, with the camera staying behind the car, and be the same each time a song is played from its start. It SHALL always follow the music, with no option of its own: the car SHALL be halfway between two lanes exactly on a drum, leaving a lane where a block stands, which it SHALL never touch; blocks SHALL be seen coming, and one lane at least SHALL always be free. It SHALL answer the song's hardest drums, 0.6 s apart at least; the others SHALL only light the neon faintly. Its speed SHALL follow the song's tempo and how strong the song is there. Without known drums (another device's music, a break), it SHALL cruise on an empty road, changing lane now and then. Its colours SHALL be the album's, a red or green one included, and shades of Lithium's orange without any, without a cover, or with the artwork's colours turned off. It SHALL stop with the song, and be a still picture under reduced motion. Where 3D can't be drawn, the choice SHALL NOT be listed, and covers SHALL show if it was chosen. No more than three strong changes of light a second SHALL show.

#### Scenario: On the beat
- **WHEN** a song with clear drums plays with "Night drive"
- **THEN** within a few seconds blocks come, and the car changes lane on the drums to avoid each

#### Scenario: Paused
- **WHEN** the song is paused
- **THEN** the picture stays as it is, and nothing is drawn any more

#### Scenario: An album without colour
- **WHEN** a song whose cover is black and white plays
- **THEN** the road, the sun and the city are in shades of orange

#### Scenario: Another place in the song
- **WHEN** someone moves the seekbar
- **THEN** the road fades in at that place, and the car follows the drums from there

#### Scenario: No 3D
- **WHEN** the browser can't draw 3D and "Night drive" was chosen before
- **THEN** the covers show, and the menu doesn't list "Night drive"
