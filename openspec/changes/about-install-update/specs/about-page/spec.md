## MODIFIED Requirements

### Requirement: Check for updates from About
The About page SHALL offer a "Check for updates" button on every platform. It SHALL be reachable with a D-pad. Its result SHALL be announced in a status line.

#### Scenario: Desktop app
- **WHEN** the person presses Check for updates in the desktop app
- **THEN** the app runs its updater's check, the same as Settings → Devices
- **AND** a newer version is offered in a note with Install and restart
- **AND** the About page shows its own Install and restart button, which installs the update the same way and restarts the app

#### Scenario: A newer release exists
- **WHEN** the person presses Check for updates outside the desktop app, and GitHub lists a published release newer than the running version
- **THEN** the status says "Lithium <version> is available", with a link to that version's changelog entry
- **AND** it says where the update comes from: with the server, for a page the server serves; from where it was installed, for a TV or phone app

#### Scenario: Up to date
- **WHEN** no published release is newer than the running version
- **THEN** the status says "Lithium is up to date"

#### Scenario: Only published app releases count
- **WHEN** GitHub lists drafts, pre-releases or FFmpeg releases (`ffmpeg-…`)
- **THEN** they are ignored when finding the newest version

#### Scenario: The check fails
- **WHEN** GitHub can't be reached or refuses the request
- **THEN** the status says "Couldn’t check for updates", with the reason, and the button can be pressed again
