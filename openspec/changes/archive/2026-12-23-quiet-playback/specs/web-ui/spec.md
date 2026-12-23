## MODIFIED Requirements

### Requirement: Up next and episodes
When playing an episode, the player SHALL list the season's episodes (watched state, progress) and play the one chosen, from the same server when it has it. Thirty seconds before the end, or at the start of the credits when known, it SHALL show "Up next" with the next episode (the next season's first after a finale) and a 10-second countdown, then play it, unless cancelled. When the episode has intro or credits markers, the player SHALL show "Skip intro" while in the intro and "Skip credits" while in the credits. The next episode, from Up next, the end screen or Skip credits, SHALL open with the controls hidden, and its start SHALL NOT bring them up; Skip intro SHALL leave them hidden while the stream settles.

#### Scenario: Binge
- **WHEN** an episode reaches its last 30 seconds and the person does nothing
- **THEN** the next episode starts after the countdown

#### Scenario: Cancel
- **WHEN** the person presses "Cancel" on the Up next card
- **THEN** the episode plays to its end and the player stays on it

#### Scenario: The next episode, quietly
- **WHEN** the person presses the Up next card, or the end screen plays the next episode
- **THEN** it starts playing with the controls hidden
