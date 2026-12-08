## ADDED Requirements

### Requirement: A native macOS 26 icon
The Mac apps (Lithium, Lithium Server) SHALL ship an Icon Composer icon, so macOS 26 shows them full size on their dark grey tile, without the system's grey plate; macOS before 26 SHALL get an `.icns` drawn the same way. The desktop app's mark SHALL fill most of its tile.

#### Scenario: The Dock on macOS 26
- **WHEN** Lithium is in the Dock on macOS 26, in light or dark mode
- **THEN** its icon is the dark grey tile with the large Lithium mark, at the size of other native app icons, with no light plate around it

#### Scenario: A release build without Xcode 26
- **WHEN** a macOS runner has no Xcode 26
- **THEN** the release warns and the apps ship with the old icon only
