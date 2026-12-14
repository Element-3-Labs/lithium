## ADDED Requirements

### Requirement: Holding Down closes the full-screen player
In the web UI, holding Down (about half a second) while the full-screen music player is open SHALL close it, unless the queue panel is open or a text field has focus. A short Down SHALL keep moving focus, and the held key's repeats SHALL not move focus on the page underneath.

#### Scenario: Held Down
- **WHEN** the full-screen player is open and the person holds Down
- **THEN** the full-screen player closes

#### Scenario: Short Down
- **WHEN** the full-screen player is open and the person presses Down briefly
- **THEN** it stays open
