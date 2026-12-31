## ADDED Requirements

### Requirement: The full-screen player's scenes alone
While "Waves" or "Night drive" shows, the full-screen music player SHALL have a button at the screen's bottom right that hides all that is over the scene: the cover, the names, the seekbar, the controls, the button that closes the player and Stop. Hidden, none of it SHALL be reachable by pointer, keyboard, remote or screen reader; the music, the scene and the button SHALL stay, and the sea of "Waves" SHALL NOT be darker where the names and controls were. The button itself SHALL fade out after 4 seconds without the mouse moving, a tap or a key, whether the rest is hidden or not, and SHALL come back at once with any of them; a tap that brings it back SHALL NOT press it. The same button SHALL show it all again, and SHALL say which of the two it does. It SHALL stay hidden from song to song, and show again when the player is opened again, or when a song can't be played. The other animations SHALL NOT have the button.

#### Scenario: Hidden, then back
- **WHEN** someone presses "Hide the player" over "Night drive", then "Show the player"
- **THEN** only the road and the button are on the screen, then everything is back where it was

#### Scenario: Nobody moves
- **WHEN** the mouse is still for 4 seconds, then moves
- **THEN** the button fades out, then is back

#### Scenario: With a remote
- **WHEN** someone moves to the button with the arrows and presses OK
- **THEN** the rest goes, and focus stays on the button

#### Scenario: Opened again
- **WHEN** the player is closed while its controls are hidden, then opened
- **THEN** the controls show
