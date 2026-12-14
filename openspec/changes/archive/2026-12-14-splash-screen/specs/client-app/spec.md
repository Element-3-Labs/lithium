## ADDED Requirements

### Requirement: Splash screen
Every app SHALL open on the animated Lithium logo, muted, 250 px and centered on the charcoal ground: its first frame for 1 s, then the animation to its end, then a quick fade out; it SHALL stay until the app shows its first page if that comes later, and no longer than 8 s. Under reduced motion it SHALL stay on the first frame and go as soon as the app is ready. It SHALL never take the focus. Each native launch screen SHALL show the same first frame at the same size. The desktop's secondary windows (tray, voice) SHALL open without it.

#### Scenario: Quick start
- **WHEN** the app is ready before the animation ends
- **THEN** the splash goes at the animation's end

#### Scenario: Slow start
- **WHEN** the app is ready after the animation ends
- **THEN** the splash stays on the last frame until the app is ready, 8 s at most

#### Scenario: The video doesn't play
- **WHEN** the video fails to load
- **THEN** the splash goes as soon as the app is ready
