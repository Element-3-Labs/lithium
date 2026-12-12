# Spec Delta

## Purpose
How an admin learns whether a server runs the newest Lithium and, for a server run by the Lithium Server app, starts its update from any of their apps.

## ADDED Requirements

### Requirement: A server's update status, for admins
The server SHALL tell its owners and admins its version, the newest published Lithium release (read from Lithium's release feed, at most every 10 minutes unless asked to check again), whether that release is newer, and how this server updates: `server-app` (it can update from here), `desktop` (with the desktop app it runs in), or `manual` (anything else: Docker, an archive). Other people SHALL get "Only the server's owners and admins can do this".

#### Scenario: A newer release is out
- **WHEN** an admin asks a server running 0.6.1 for its update status, and the feed's release is 0.6.2
- **THEN** the answer has version 0.6.1, latest 0.6.2, newer true, and how it updates

#### Scenario: Check again
- **WHEN** an admin asks for the status with a fresh check
- **THEN** the server reads the feed again instead of its cached answer

#### Scenario: The feed can't be read
- **WHEN** the release feed doesn't answer or answers something unexpected
- **THEN** the status has no latest version and says why, and the server keeps working

#### Scenario: Not an admin
- **WHEN** a person who isn't an owner or admin asks
- **THEN** the server refuses with "Only the server's owners and admins can do this"

### Requirement: Update a server run by the Lithium Server app
An admin SHALL be able to ask a server run by the Lithium Server app to update now. The server SHALL hand the request to that app, which SHALL download, verify and install the newest release and start the server again on it, even while something plays (the admin chose to). The update status SHALL say `requested` from the request until the app takes it, `installing` once it has, and a failure with its reason when it fails, after which the server runs on as before. A server run any other way SHALL refuse the request and say how it updates.

#### Scenario: Update requested
- **WHEN** an admin asks a server run by the Lithium Server app to update, and a newer release is out
- **THEN** the status says `requested`, then `installing` once the app takes it
- **AND** the server stops, the app installs the update and starts the server again, which then reports the new version

#### Scenario: Nothing newer
- **WHEN** an admin asks to update and the server already runs the newest release
- **THEN** the server refuses with "This server runs the newest Lithium"

#### Scenario: The update fails
- **WHEN** the app can't download, verify or install the update
- **THEN** the server runs on its version and the status says the update failed, with the reason
- **AND** an admin can ask again

#### Scenario: Not run by the Lithium Server app
- **WHEN** an admin asks a server run in Docker, from an archive or inside the desktop app to update
- **THEN** the server refuses and says how it updates (pull the new image or archive; update the desktop app)
