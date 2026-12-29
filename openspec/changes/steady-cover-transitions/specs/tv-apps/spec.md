## MODIFIED Requirements

### Requirement: Apple TV full-screen player song transitions
When the song changes in the open full-screen music player and its cover differs, the Apple TV app SHALL slide and fade the covers in the queue's direction and slide the blurred cover behind the same way by about 100 px while cross-fading it, with no edge showing, as the web player does, once the new cover has loaded (800 ms at most). With Reduce Motion on, both SHALL change without sliding.

#### Scenario: Previous on Apple TV
- **WHEN** the person presses Previous track and that song has another cover
- **THEN** the cover leaves to the right as the new one comes in from the left, and the background slides and cross-fades the same way
