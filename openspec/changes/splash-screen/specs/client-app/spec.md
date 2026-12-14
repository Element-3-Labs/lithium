## ADDED Requirements

### Requirement: Splash screen
Every app SHALL open on the Lithium logo, large and centered on the charcoal ground, until the app shows its first page, and for no longer than 2 s. It SHALL fade out (without motion under reduced motion) and never take the focus. The desktop's secondary windows (tray, voice) SHALL open without it.

#### Scenario: Slow server
- **WHEN** the server takes longer than 2 s to answer at launch
- **THEN** the splash is gone after 2 s anyway

#### Scenario: Quick start
- **WHEN** the app has loaded the session before 2 s
- **THEN** the splash fades out right away
