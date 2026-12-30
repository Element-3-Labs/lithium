## ADDED Requirements

### Requirement: Full-screen player audio spectrum
Among what can show in the cover's place, the full-screen music player SHALL offer "Audio spectrum". The seekbar SHALL then be in the very middle of the screen's height (but on an upright phone), whatever is above or below it, and its line SHALL go on from its left end to the screen's left edge, bending there with the sound's spectrum (the bass at the edge, the treble towards the bar) and flat where it meets the bar. On an upright phone, the bar SHALL keep its full width, all of the player SHALL be at the bottom of the screen, and the line SHALL leave the screen at the bar's left and cross it above, about halfway between the title and the top. The line SHALL have the song's accent colour, and SHALL not answer to anything: only the seekbar does. The song's blurred cover (the smoke, without one) SHALL stay behind. Quiet and loud songs SHALL move it alike, and the volume SHALL not change it. Paused, it SHALL ease flat and nothing more be drawn; under reduced motion it SHALL always be flat and still. Where the sound can't be heard (a song converted while streaming on an iPhone or iPad, another app's music while it is controlled, no Web Audio), it SHALL make a calm, slow wave while the song plays. The lyrics SHALL take the line's room while open.

Its option SHALL be "Glow", off by default: the line and the bar's played part crackle like an electric current in a halo of the same colour, the handle staying steady; the halo's brightness SHALL not follow the music. Paused, or under reduced motion, only the halo SHALL stay. Both choices SHALL apply at once and be remembered on the device.

#### Scenario: Chosen
- **WHEN** someone picks "Audio spectrum" and a song plays
- **THEN** the seekbar moves to the middle of the screen, and its line reaches the left edge, bending with the music in the song's colour

#### Scenario: Only the seekbar
- **WHEN** someone clicks the line left of the seekbar
- **THEN** nothing happens; clicking the seekbar seeks

#### Scenario: Glow
- **WHEN** "Glow" is turned on
- **THEN** the line and the seekbar's played part glow and crackle at once, and still do after the app restarts

#### Scenario: A sound that can't be heard
- **WHEN** another app that plays music is being controlled
- **THEN** the line waves slowly, and goes flat when that music is paused
