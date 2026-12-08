## ADDED Requirements

### Requirement: Thanks with a way to join
The homepage's sponsor thanks SHALL end with a Donate button, and SHALL greet the visitor with a short confetti burst from the avatar the first time it comes into view, except under reduced motion.

#### Scenario: Scrolling to the thanks
- **WHEN** the thanks section first comes mostly into view
- **THEN** amber confetti bursts from the avatar once, and is gone within two seconds

#### Scenario: Reduced motion
- **WHEN** the visitor prefers reduced motion
- **THEN** no confetti is shown
