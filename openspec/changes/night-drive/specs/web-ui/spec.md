## ADDED Requirements

### Requirement: Night drive in the full-screen player
The full-screen music player's animation choice SHALL offer "Night drive": behind the whole player, a car seen from behind on an endless road of three lanes, which goes away in the middle of the cover's square; the names, the seekbar and the controls SHALL stay where they are with "Covers", and be white with a thick edge in the album's colour, readable over any part of the scene. A title of several words SHALL be on two lines when each half fits. The lyrics SHALL be written straight on the scene in the same way. Now and then a small black screen beside the road SHALL show Lithium's logo and name in the album's colour, in TV noise. The road SHALL be made as the song plays, turn softly, with the camera staying behind the car, and be the same each time a song is played from its start. It SHALL always follow the music, with no option of its own: the car SHALL be halfway between two lanes exactly on a drum, leaving a lane where a block stands, which it SHALL never touch; blocks SHALL be seen coming, and one lane at least SHALL always be free. Where the song is strong, now and then, a ramp SHALL stand in the car's lane: the car SHALL jump off it, hang in the air, then drop and strike the road exactly on one of the hardest bass drums, with sparks from under it. Other things SHALL come more seldom, each on a drum of the song: arrows which speed the car up to where a part of the song sets off, never where the song is calm; doors which close on two hard drums with the car between them; and slower cars instead of some of the blocks, overtaken without touching them. When it's quick, the car SHALL drift as it changes lane. It SHALL answer the song's hardest drums, 0.6 s apart at least; the others SHALL only light the neon faintly. Its speed SHALL follow the song: slow where it's calm, quick where its drums are many and it's strong, never changing at once. From one song to the next it SHALL be the same road: the car slows down, the colours turn gradually into the next song's, and the car goes on at that song's pace. Without known drums (another device's music, a break), it SHALL cruise on an empty road, changing lane now and then. Its colours SHALL be the album's, a red or green one included, and shades of Lithium's orange without any, without a cover, or with the artwork's colours turned off. It SHALL come to a stop with the song, and be a still picture under reduced motion. Where 3D can't be drawn, or only without a graphics card, the choice SHALL NOT be listed, and covers SHALL show if it was chosen. No more than three strong changes of light a second SHALL show.

#### Scenario: On the beat
- **WHEN** a song with clear drums plays with "Night drive"
- **THEN** within a few seconds blocks come, and the car changes lane on the drums to avoid each

#### Scenario: A jump
- **WHEN** a strong part of a song plays
- **THEN** within some seconds the car climbs a ramp, flies, and lands on a hard drum with a spray of sparks; in quiet parts there are no ramps

#### Scenario: A chorus
- **WHEN** a song already lively goes on to a stronger part
- **THEN** the car speeds up over arrows just before it; where the song is calm there are no arrows

#### Scenario: Paused
- **WHEN** the song is paused
- **THEN** the car slows down to a stop, then nothing is drawn any more

#### Scenario: The next song
- **WHEN** another song begins, at the end of one or by choice
- **THEN** the road goes on without starting again: the car slows down, the colours change gradually, then it takes the new song's pace

#### Scenario: An album without colour
- **WHEN** a song whose cover is black and white plays
- **THEN** the road, the sun and the city are in shades of orange

#### Scenario: Another place in the song
- **WHEN** someone moves the seekbar
- **THEN** the car goes on from where it is, the blocks there sink and others rise, and it follows the drums from there

#### Scenario: No 3D
- **WHEN** the browser can't draw 3D and "Night drive" was chosen before
- **THEN** the covers show, and the menu doesn't list "Night drive"
