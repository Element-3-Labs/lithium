## ADDED Requirements

### Requirement: Release builds for every desktop
A version tag SHALL produce, in a draft GitHub release:
- the desktop app for macOS (Apple silicon and Intel), Windows and Linux;
- a server archive for each, with the server, its web UI and Lithium's FFmpeg.

The macOS app SHALL require macOS 12 or later. When the signing secrets are set, the macOS app SHALL be signed with a Developer ID and notarized, and the Windows installer signed.

#### Scenario: Tagging a version
- **WHEN** a maintainer pushes the tag `v0.2.0`
- **THEN** a draft release "Lithium 0.2.0" holds the installers and server archives for every platform, each with FFmpeg inside

### Requirement: The app updates itself
The desktop app SHALL check the latest release at start. It SHALL only install an update whose signature matches Lithium's update key, and SHALL offer to install it and restart rather than restart by itself.

#### Scenario: A new version is out
- **WHEN** a person opens Lithium 0.1.0 after 0.2.0 was released
- **THEN** the app says "Lithium 0.2.0 is available" with "Install and restart", and installs it only when they choose to

### Requirement: Release builds don't log debug traces
Diagnostics written for development (input events, internal states) SHALL only be in debug builds.

#### Scenario: Mouse buttons in a release build
- **WHEN** a person presses the mouse's back button in the released app
- **THEN** it goes back, and nothing is written about the event
