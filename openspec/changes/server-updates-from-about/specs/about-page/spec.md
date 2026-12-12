# Spec Delta

## ADDED Requirements

### Requirement: Servers' updates on About
About SHALL list each signed-in server with its version. For a server the person administers, it SHALL also say whether a newer Lithium is out and how that server updates; for one run by the Lithium Server app, it SHALL offer **Update server**, reachable with a D-pad, and follow the update until the server is back. "Check for updates" SHALL check the servers again too. This SHALL hold on the web UI (every app around it) and on Apple TV.

#### Scenario: A server can update from here
- **WHEN** an admin opens About and their server, run by the Lithium Server app, runs 0.6.1 while 0.6.2 is out
- **THEN** its line says "0.6.1 · Lithium 0.6.2 is available" with an **Update server** button

#### Scenario: Updating a server
- **WHEN** the admin presses Update server
- **THEN** its line says it's updating, then "Restarting…" while the server is away
- **AND** once the server answers again, its line shows the new version, and the status line announces "<server> runs Lithium <version>"

#### Scenario: The update fails
- **WHEN** the server reports that its update failed
- **THEN** its line says "Couldn’t update", with the reason, and Update server can be pressed again

#### Scenario: A server that updates elsewhere
- **WHEN** a newer Lithium is out for a server run in Docker, from an archive or inside the desktop app
- **THEN** its line says so and how it updates (pull the new image or archive; it updates with the desktop app), with no button

#### Scenario: Not an admin
- **WHEN** a person who doesn't administer a server opens About
- **THEN** its line shows its version only

#### Scenario: Up to date
- **WHEN** a server runs the newest release
- **THEN** its line shows its version and "up to date"
