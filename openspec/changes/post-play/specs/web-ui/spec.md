## MODIFIED Requirements

### Requirement: Up next and episodes
When playing an episode, the player SHALL list the season's episodes (watched state, progress) and play the one chosen, from the same server when it has it. Thirty seconds before the end, or at the start of the credits when known, it SHALL show "Up next" with the next episode (the next season's first after a finale) and a 10-second countdown, then play it, unless cancelled. When the episode has intro or credits markers, the player SHALL show "Skip intro" while in the intro and "Skip credits" while in the credits. When an episode with a next one ends, or the person goes back once it is past the point "Up next" shows, the player SHALL show a post-play screen: the finished episode, marked watched, and the next episode as a thumbnail with a Play icon, focused, that plays it. At the natural end, unless Up next was cancelled, it SHALL count down 10 seconds and play the next episode; any key, touch or remote press SHALL stop the count. Going back from the post-play screen SHALL close the player. Videos played from a queue SHALL go on to the next one as before.

#### Scenario: Binge
- **WHEN** an episode reaches its last 30 seconds and the person does nothing
- **THEN** the next episode starts after the countdown

#### Scenario: Cancel
- **WHEN** the person presses "Cancel" on the Up next card
- **THEN** the episode plays to its end, and the post-play screen shows the next episode focused, without a countdown

#### Scenario: The end
- **WHEN** an episode with a next one plays to its end
- **THEN** the post-play screen shows the finished and the next episode, focused, counts down and plays it

#### Scenario: Back after the credits
- **WHEN** the person presses Back (Esc, Menu) once the episode is past the point "Up next" shows
- **THEN** the episode pauses and the post-play screen shows, without a countdown; Back again closes the player
