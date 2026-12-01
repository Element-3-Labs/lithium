## ADDED Requirements

### Requirement: Sliders with a D-pad
On a TV (the 10-foot interface), a slider (seek bar, volume) reached with Tab or the arrow keys SHALL only be focused: every arrow SHALL move focus to the next control in that direction, and never change its value. OK/Enter, or a click or press on it, SHALL start adjusting it: Left and Right then change its value, and its handle SHALL look different (larger, with a solid ring). OK/Enter again, Back/Escape, Up or Down SHALL stop adjusting, focus staying on the slider (Up and Down then move focus on); Back/Escape SHALL do nothing else (it neither closes the player nor goes back a page). Leaving the slider SHALL stop adjusting. Each slider SHALL tell screen readers to press OK to change it. With a keyboard (not a TV), a focused slider SHALL take Left and Right at once to change its value, as sliders do, and Up and Down SHALL move focus on; OK and Back/Escape are not its business there.

#### Scenario: Past the seek bar
- **WHEN** a person on a TV moving with the arrow keys reaches the music bar's seek bar and presses Right
- **THEN** the Queue button has focus and the track's position is unchanged

#### Scenario: Seek with a remote
- **WHEN** a person on a TV presses OK on the focused seek bar, then Left
- **THEN** the track seeks back

#### Scenario: Done seeking
- **WHEN** a person adjusting the seek bar presses Back
- **THEN** they stop adjusting, focus stays on the seek bar, and the player stays open

#### Scenario: Seek with a keyboard
- **WHEN** a person on a computer focuses the seek bar and presses Right
- **THEN** the track seeks forward and focus stays on the seek bar
