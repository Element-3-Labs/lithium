## ADDED Requirements

### Requirement: Splash where videos can't start by themselves
Where the system refuses to play the splash's video by itself (iOS in Low Power Mode), the same animation SHALL play as an image, for as long. The iPhone app SHALL keep its launch screen until the page has drawn the same first frame, with nothing blank between them.

#### Scenario: An iPhone in Low Power Mode
- **WHEN** Lithium opens on an iPhone in Low Power Mode
- **THEN** the logo stays on screen from the launch, plays its animation to the end, then fades out

### Requirement: No black flash before the splash's animation
The logo's still first frame SHALL stay under the splash's video, so the logo is on screen without a break from the launch screen to the end of the animation, on every app. In the web UI and the apps built on it, the video SHALL fade in over the still once it has drawn a frame.

#### Scenario: The player is slow to draw its first frame
- **WHEN** the video starts and the player has drawn nothing yet
- **THEN** the still logo shows, and the video fades in over it
