## ADDED Requirements

### Requirement: Server downloads per platform
The download page SHALL link the standalone server archive of the release it was built for, per system and architecture: Linux (x64, arm64, 32-bit Arm), macOS (Apple silicon, Intel) and Windows (x64, Arm). It SHALL link only archives the release has, and SHALL show a Docker card linking the Docker install instructions.

#### Scenario: Release with every archive
- **WHEN** the site is built for version 0.3.0 and the release has every server archive
- **THEN** the Linux card links `lithium-server-0.3.0-x86_64-unknown-linux-gnu.tar.gz`, with "arm64" and "32-bit Arm" links to the other Linux archives

#### Scenario: Missing archive
- **WHEN** the release has no Windows on Arm archive
- **THEN** the Windows card links the x64 archive only

#### Scenario: No release version
- **WHEN** the site is built without a release version
- **THEN** the server cards and the Docker card show "Coming soon"
