# about-page Specification

## Purpose
TBD - created by archiving change about-updates. Update Purpose after archive.

## Requirements

### Requirement: Check for updates from About
The About page SHALL offer a "Check for updates" button on every platform. It SHALL be reachable with a D-pad. Its result SHALL be announced in a status line.

#### Scenario: Desktop app
- **WHEN** the person presses Check for updates in the desktop app
- **THEN** the app runs its updater's check, the same as Settings → Devices
- **AND** a newer version is offered in a note with Install and restart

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

### Requirement: Server updates wait for people watching
While anything plays on the server, `POST /api/v1/server/update` SHALL answer `waiting` with who plays what, and the update SHALL install once nothing plays any more. With `now=true` it SHALL install at once. About SHALL name who it waits for, link what they watch, and offer "Update now".

#### Scenario: Someone watches
- **WHEN** an admin, or an agent, updates the server while someone watches an episode
- **THEN** the server doesn't restart until they're done, and About says who it waits for

#### Scenario: Update now
- **WHEN** the admin chooses Update now
- **THEN** the server installs the update and restarts at once
