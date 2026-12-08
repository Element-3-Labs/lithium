## ADDED Requirements

### Requirement: Default backdrop glow
Pages without artwork of their own SHALL show the website's amber glow, with film grain, in the top-right corner behind the content. The glow SHALL NOT animate under reduced motion or in TV mode.

#### Scenario: A page without artwork
- **WHEN** a signed-in person opens Settings
- **THEN** a soft amber glow lights the top-right corner, and no photo is shown

#### Scenario: Reduced motion or TV
- **WHEN** reduced motion is on, or the app runs in TV mode
- **THEN** the glow is shown still
