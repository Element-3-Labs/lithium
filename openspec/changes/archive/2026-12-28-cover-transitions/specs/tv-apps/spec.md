## ADDED Requirements

### Requirement: Apple TV full-screen player song transitions
When the song changes in the open full-screen music player and its cover differs, the Apple TV app SHALL slide and fade the covers in the queue's direction and cross-fade the blurred cover behind, as the web player does. With Reduce Motion on, the covers SHALL change without sliding.

#### Scenario: Previous on Apple TV
- **WHEN** the person presses Previous track and that song has another cover
- **THEN** the cover leaves to the right as the new one comes in from the left, and the background cross-fades
