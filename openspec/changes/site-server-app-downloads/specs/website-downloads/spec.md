## ADDED Requirements

### Requirement: Server app downloads apart from the standalone server
The download page SHALL show the Lithium Server app's installers in their own section, apart from the standalone server archives, linking only installers the release has.

#### Scenario: Release with the Server app
- **WHEN** the site is built for version 0.3.0 and the release has `Lithium-Server_0.3.0_aarch64-apple-darwin.dmg` and `Lithium-Server_0.3.0_x86_64-apple-darwin.dmg`
- **THEN** the "Lithium Server app" section's macOS card links the Apple silicon installer, with an "Intel Mac" link, and the "Standalone server (binaries)" section's macOS card links the server archives

#### Scenario: Release without the Server app
- **WHEN** the release has no `Lithium-Server_` installers
- **THEN** the "Lithium Server app" cards show "Coming soon"
