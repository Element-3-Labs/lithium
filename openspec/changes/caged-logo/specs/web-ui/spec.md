## MODIFIED Requirements

### Requirement: Full-screen player without a cover
When the playing music has no cover of its own (no picture, the cover the server draws, or a picture that fails to load), the full-screen player SHALL show a logo in the cover's place, held in its square as in a cage, over smoke: it SHALL drift irregularly about the middle, each song from its own place, and never leave the square. The player SHALL take the colours of the logo shown for its background, smoke, lights and controls, readable whatever they are: a logo without colour gives neutral ones. The logo SHALL be the server's own when it has one, in its own shape, else Lithium's. The square SHALL have no ground and no border of its own, so that the smoke shows through. When the logo hits a wall, a soft light SHALL leave the exact point hit through the smoke, in the direction the logo was going, and fade. The logo and the smoke SHALL move only while the music plays, and SHALL go on from one such song to the next. Under reduced motion they SHALL be still, the logo in the middle. Tiles, lists and the music bar SHALL keep the drawn cover.

#### Scenario: Playing and pausing
- **WHEN** a song without a cover plays in the full-screen player, then is paused
- **THEN** the logo and the smoke drift, then both stop where they are

#### Scenario: A picture that can't be loaded
- **WHEN** the song has a cover but its picture fails to load
- **THEN** the caged logo takes its place

#### Scenario: The next song has a cover
- **WHEN** the next song has a cover
- **THEN** its cover, blurred background and colours replace the logo and the smoke

#### Scenario: Reduced motion
- **WHEN** the device asks for reduced motion
- **THEN** the logo rests in the middle of its square and nothing moves

### Requirement: Player logo setting
Settings → Server SHALL let admins replace the logo shown for music without a cover in the full-screen player by a JPEG, PNG or WebP picture, with a preview, and go back to Lithium's. A refused file SHALL say why.

#### Scenario: A logo of one's own
- **WHEN** an admin picks a picture under Player logo
- **THEN** the button shows it is being sent, the preview shows it, and it takes the logo's place in the full-screen player for everyone on that server

#### Scenario: The logo's colours
- **WHEN** the server's own logo is green and music without a cover plays
- **THEN** the smoke, the lights and the accent are green, on a dark green ground

#### Scenario: Back to Lithium's
- **WHEN** an admin presses "Use Lithium’s"
- **THEN** the Lithium logo is back

### Requirement: Full-screen player animation choice
The full-screen music player SHALL offer, at the bottom left of the cover, a choice of what shows there: "Covers" (the default), "Caged logo" or "Queue". It SHALL show when "React to the music" does: on hover or focus, and on a touch screen for 4 seconds after a tap anywhere in the player. With "Covers", covers show, and the caged logo takes the place of a missing one. With "Caged logo", the caged logo, its smoke and its colours SHALL show for every song. With "Queue", a list of the queue SHALL take the cover's square, over the song's blurred cover (or the smoke) and colours: the playing song larger, one played song above it, the next ones under it, and "Nothing after this one." after the last; the choice SHALL then always show, under the list. The list SHALL scroll to each new song, at once under reduced motion, and otherwise stay where it was scrolled. Pressing a song SHALL play it, keeping the ones before it in the queue; pressing the playing one SHALL pause or play it; each song's menu SHALL lead to its album and artist. While another app is controlled, it SHALL be that app's queue, and a pressed song SHALL show a spinner until that app answers. Each animation SHALL have its own options, shown at the bottom right of the cover only while it is the one on screen. "Queue" has none. The two others have "React to the music", a choice for each, off by default for the covers and on for the logo: the covers pulse with the bass, and every bass drum, quick ones included, and every snare that isn't in a quick run (0.28 s or less from another drum) throws the logo at a wall, not bass guitar notes. It SHALL gather speed on the way, be against the wall exactly on the drum, then come back about the middle; between drums too close for that, it goes from wall to wall. The wall and the place on it SHALL be random, never the same wall twice in a row, and its way SHALL NOT change once thrown, nor SHALL it jump when the song is sought. The light SHALL leave the wall at the speed the logo hit it and slow down as it fades; it SHALL be brighter and longer the harder the drum hits, against the song's other drums of its kind, and larger and brighter for a snare than for a bass drum; all of it SHALL be as strong as the song is there, against its own quiet and main parts: whole in the main part, faint in the quiet ones; at most three full lights a second SHALL show, the snares' first, then the hardest hits', and the drums between SHALL have a soft, short one. The drums SHALL be read from the song on the device, with no analysis on the server, and in the web player those of the next song while the one before plays, so its first drums count too; where the song can't be read whole (a live station, over 10 minutes), they are learned as it plays, and the lights have one strength. Off, or in a break without drums, the logo SHALL only drift about the middle, without touching a wall nor any light. The choice SHALL apply at once and be remembered on that device.

#### Scenario: Always the logo
- **WHEN** someone picks "Caged logo" while a song with a cover plays
- **THEN** the caged logo replaces the cover at once, and still does for the next songs and after the app restarts

#### Scenario: Each its options
- **WHEN** "React to the music" is on and a song with a steady beat plays with the caged logo
- **THEN** within about 3 seconds the logo hits a wall at every bass drum; turned off, it only drifts about the middle

#### Scenario: Keyboard and remote
- **WHEN** someone moves focus to the choice with the keyboard or a remote
- **THEN** it shows, and Enter or OK opens it

#### Scenario: The queue in the cover's place
- **WHEN** someone picks "Queue", then the next song starts
- **THEN** the queue's list shows in the cover's square, and slides to the new song, now the large one

#### Scenario: Another song of the list
- **WHEN** someone presses a later song in the list
- **THEN** it plays, and the songs before it stay in the queue

#### Scenario: Lyrics over the list
- **WHEN** the lyrics are opened while "Queue" is chosen
- **THEN** they take the list's place, and the list comes back when they close

#### Scenario: A quiet part, then the main one
- **WHEN** "React to the music" is on and a song goes from a quiet verse to a loud chorus
- **THEN** the lights are faint in the verse, and whole from the chorus's first drum
