## ADDED Requirements

### Requirement: Full-screen player without a cover
When the playing music has no cover of its own (no picture, the cover the server draws, or a picture that fails to load), the full-screen player SHALL show a logo bouncing in the cover's place, touching the sides of its square without leaving it, over smoke, and SHALL take the colours of the logo shown for its background, smoke, lights and controls, readable whatever they are: a logo without colour gives neutral ones. The logo SHALL be the server's own when it has one, in its own shape, else Lithium's. The square SHALL have no ground and no border of its own, so that the smoke shows through. When the logo touches a side, a soft light SHALL leave the exact point touched through the smoke, in the direction the logo was going, and fade; a corner SHALL send a larger one. The logo and the smoke SHALL move only while the music plays, and SHALL go on from one such song to the next. Under reduced motion they SHALL be still, the logo in the middle. Tiles, lists and the music bar SHALL keep the drawn cover.

#### Scenario: Playing and pausing
- **WHEN** a song without a cover plays in the full-screen player, then is paused
- **THEN** the logo bounces and the smoke drifts, then both stop where they are

#### Scenario: A picture that can't be loaded
- **WHEN** the song has a cover but its picture fails to load
- **THEN** the bouncing logo takes its place

#### Scenario: The next song has a cover
- **WHEN** the next song has a cover
- **THEN** its cover, blurred background and colours replace the logo and the smoke

#### Scenario: Reduced motion
- **WHEN** the device asks for reduced motion
- **THEN** the logo rests in the middle of its square and nothing moves

### Requirement: Player logo setting
Settings → Server SHALL let admins replace the logo that bounces in the full-screen player by a JPEG, PNG or WebP picture, with a preview, and go back to Lithium's. A refused file SHALL say why.

#### Scenario: A logo of one's own
- **WHEN** an admin picks a picture under Player logo
- **THEN** the button shows it is being sent, the preview shows it, and it bounces in the full-screen player for everyone on that server

#### Scenario: The logo's colours
- **WHEN** the server's own logo is green and music without a cover plays
- **THEN** the smoke, the lights and the accent are green, on a dark green ground

#### Scenario: Back to Lithium's
- **WHEN** an admin presses "Use Lithium’s"
- **THEN** the Lithium logo bounces again

### Requirement: Full-screen player animation choice
The full-screen music player SHALL offer, at the bottom left of the cover, a choice of what shows there: "Covers" (the default) or "DVD-like logo". It SHALL show when "React to the music" does: on hover or focus, and always on a touch screen. With "Covers", covers show, and the bouncing logo takes the place of a missing one. With "DVD-like logo", the bouncing logo, its smoke and its colours SHALL show for every song. Each animation SHALL have its own options, shown at the bottom right of the cover only while it is the one on screen. Both have "React to the music", one choice for the two, off by default: the covers pulse with the bass, and the logo, going the same way, touches a side at the bass drums, quick ones included, and at the snares that aren't in a quick run (0.28 s or less from another drum), not at bass guitar notes: from each side it goes to the next in exactly the time between two drums, however far it is, leaving slowly and gathering speed until it hits; how fast is settled as it leaves a side, never on the way. As a song starts it SHALL move at once, at its own speed until the side before the first drum when there is time for it. The light SHALL leave the side at the speed the logo hit it and slow down as it fades; the faster the logo, the brighter and more sudden it SHALL be; it SHALL also be brighter and longer the harder the drum hits, against the song's other drums of its kind, and larger and brighter for a snare than for a bass drum; at most three full lights a second SHALL show, the snares' first, then the hardest hits', and the drums between SHALL have a soft, short one. The drums SHALL be read from the song on the device, with no analysis on the server, and in the web player those of the next song while the one before plays, so its first drums count too; where the song can't be read whole (a live station, over 10 minutes), they are learned as it plays. Off, or in a break without drums, the logo SHALL go at its own constant speed. The choice SHALL apply at once and be remembered on that device.

#### Scenario: Always the logo
- **WHEN** someone picks "DVD-like logo" while a song with a cover plays
- **THEN** the bouncing logo replaces the cover at once, and still does for the next songs and after the app restarts

#### Scenario: Each its options
- **WHEN** "React to the music" is on and a song with a steady beat plays with the bouncing logo
- **THEN** within about 3 seconds the logo touches a side at every bass drum; turned off, it goes at its own speed again

#### Scenario: Keyboard and remote
- **WHEN** someone moves focus to the choice with the keyboard or a remote
- **THEN** it shows, and Enter or OK opens it

## MODIFIED Requirements

### Requirement: Full-screen player lyrics and landscape
While its lyrics are open, the full-screen music player SHALL show them in place of the cover, in a square of the cover's size: long lyrics scroll inside it, and a message ("Looking for lyrics…", "No lyrics found for this song.") is centred in it. On a phone held sideways, it SHALL show the cover beside the names and controls, all within the screen and clear of its safe areas.

#### Scenario: Lyrics open
- **WHEN** someone opens the lyrics in the full-screen player
- **THEN** the cover hides and the lyrics take its place and its size, and nothing around them moves

#### Scenario: No lyrics found
- **WHEN** the lyrics are open and the song has none
- **THEN** "No lyrics found for this song." shows in the middle of a square of the cover's size

#### Scenario: A phone held sideways
- **WHEN** the full-screen player shows on a phone in landscape
- **THEN** the cover is on the left, the names and controls on the right, and nothing is cut off or overlaps
