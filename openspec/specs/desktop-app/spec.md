# desktop-app Specification

## Purpose
TBD - created by archiving change add-desktop-shell. Update Purpose after archive.

## Requirements

### Requirement: Desktop app
The desktop app SHALL run the web UI build, with the same connect, sign-in, browse, play and server administration features as in a browser, and with a mouse and keyboard.

#### Scenario: Connect to a home server
- **WHEN** a person types their server's address in the desktop app
- **THEN** they sign in and browse as in a browser

#### Scenario: Administration in the app
- **WHEN** an owner opens Settings in the desktop app
- **THEN** the server settings open in the same window

### Requirement: Server on this computer
On desktop, "On this computer" SHALL start the bundled server, with its data in the app's data folder and reachable by other devices at home. The app SHALL then connect to it, and SHALL open the setup wizard in the app when the server has no owner yet. The server SHALL stop when the app quits.

#### Scenario: First run
- **WHEN** someone picks "On this computer" on a fresh install
- **THEN** the server starts and the setup wizard opens in the app; afterwards they are signed in

#### Scenario: Quit
- **WHEN** the desktop app quits
- **THEN** the server process it started is stopped

### Requirement: Narrow permissions
The app's web view SHALL only reach the app's own commands, with no shell or filesystem access.

#### Scenario: No shell
- **WHEN** code in the web view tries to run a program
- **THEN** there is no API for it
