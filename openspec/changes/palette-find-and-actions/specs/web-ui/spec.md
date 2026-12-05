## ADDED Requirements

### Requirement: Find and actions palettes
The web UI SHALL offer two palettes, never on a TV. Cmd/Ctrl+P SHALL find titles, people and pages, and SHALL list no actions until a title's actions are asked for (→) or a verb is typed ("play …"). Cmd/Ctrl+Shift+P SHALL list actions only: those of what is open first, then those available from anywhere. A palette's shortcut SHALL close it when it is open, and switch to it when the other one is.

#### Scenario: Finding without actions
- **WHEN** the person presses Cmd+P with nothing typed
- **THEN** recent titles and places are listed, and no actions

#### Scenario: A title's actions
- **WHEN** the person selects a title in Cmd+P and presses →
- **THEN** its actions (Play, Shuffle, Add to queue…) are listed

#### Scenario: Actions of the player
- **WHEN** a video plays and the person presses Cmd+Shift+P
- **THEN** the player's actions (Pause, Subtitles…) come first, then actions like Sign out

#### Scenario: A spoken or typed verb
- **WHEN** the person types "play muse" in Cmd+P
- **THEN** "Play Muse" is offered and Enter plays it
