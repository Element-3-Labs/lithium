## ADDED Requirements

### Requirement: Splash where videos can't start by themselves
Where the system refuses to play the splash's video by itself (iOS in Low Power Mode), the same animation SHALL play as an image, for as long. The iPhone app SHALL keep its launch screen until the page has drawn the same first frame, with nothing blank between them.

#### Scenario: An iPhone in Low Power Mode
- **WHEN** Lithium opens on an iPhone in Low Power Mode
- **THEN** the logo stays on screen from the launch, plays its animation to the end, then fades out
