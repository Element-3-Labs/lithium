## MODIFIED Requirements

### Requirement: Full-screen player animation choice
The full-screen music player SHALL offer, at the bottom left of the cover, a choice of what shows there: "Covers" (the default), "DVD-like logo" or "Queue". It SHALL show when "React to the music" does: on hover or focus, and on a touch screen for 4 seconds after a tap anywhere in the player. With "Covers", covers show, and the bouncing logo takes the place of a missing one. With "DVD-like logo", the bouncing logo, its smoke and its colours SHALL show for every song. With "Queue", a list of the queue SHALL take the cover's square, over the song's blurred cover (or the smoke) and colours: the playing song larger, one played song above it, the next ones under it, and "Nothing after this one." after the last; the choice SHALL then always show, under the list. The list SHALL scroll to each new song, at once under reduced motion, and otherwise stay where it was scrolled. Pressing a song SHALL play it, keeping the ones before it in the queue; pressing the playing one SHALL pause or play it; each song's menu SHALL lead to its album and artist. While another app is controlled, it SHALL be that app's queue, and a pressed song SHALL show a spinner until that app answers. Each animation SHALL have its own options, shown at the bottom right of the cover only while it is the one on screen. "Queue" has none. The two others have "React to the music", one choice for the two, off by default: the covers pulse with the bass, and the logo, going the same way, touches a side at the bass drums, quick ones included, and at the snares that aren't in a quick run (0.28 s or less from another drum), not at bass guitar notes: from each side it goes to the next in exactly the time between two drums, however far it is, leaving slowly and gathering speed until it hits; how fast is settled as it leaves a side, never on the way. As a song starts it SHALL move at once, at its own speed until the side before the first drum when there is time for it. The light SHALL leave the side at the speed the logo hit it and slow down as it fades; the faster the logo, the brighter and more sudden it SHALL be; it SHALL also be brighter and longer the harder the drum hits, against the song's other drums of its kind, and larger and brighter for a snare than for a bass drum; at most three full lights a second SHALL show, the snares' first, then the hardest hits', and the drums between SHALL have a soft, short one. The drums SHALL be read from the song on the device, with no analysis on the server, and in the web player those of the next song while the one before plays, so its first drums count too; where the song can't be read whole (a live station, over 10 minutes), they are learned as it plays. Off, or in a break without drums, the logo SHALL go at its own constant speed. The choice SHALL apply at once and be remembered on that device.

#### Scenario: Always the logo
- **WHEN** someone picks "DVD-like logo" while a song with a cover plays
- **THEN** the bouncing logo replaces the cover at once, and still does for the next songs and after the app restarts

#### Scenario: Each its options
- **WHEN** "React to the music" is on and a song with a steady beat plays with the bouncing logo
- **THEN** within about 3 seconds the logo touches a side at every bass drum; turned off, it goes at its own speed again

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
