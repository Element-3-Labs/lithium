## ADDED Requirements

### Requirement: Server updates from About
For each server the person is an owner or admin of, About SHALL offer "Check for server updates", answered by `GET /api/v1/server/update` with the running version, the newer release if any, and how the server updates. "Update server" SHALL show when the server installs the release itself (from Lithium's archive) or through the Lithium Server app, and `POST /api/v1/server/update` SHALL start it. A server from the archive SHALL install only an archive whose signature matches Lithium's update key, keep the files it replaces, and start again with the same arguments; the page SHALL say which version it came back on. A desktop app's server and a Docker container SHALL say how they update instead (`409` to the POST). People who aren't admins SHALL see no server update.

#### Scenario: One click
- **WHEN** the owner checks for server updates and a newer release exists, then chooses Update server
- **THEN** the server swaps in the release's files and starts again, and About says it's updated

#### Scenario: A wrong signature
- **WHEN** the archive's signature doesn't match Lithium's update key
- **THEN** nothing is replaced, and the update fails with "isn't signed by Lithium"

#### Scenario: The Lithium Server app
- **WHEN** an admin updates a server the Lithium Server app runs
- **THEN** the app installs the release within a minute and starts the server again
