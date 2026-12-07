## ADDED Requirements

### Requirement: Device pages show each device at its best
Each device page SHALL show what Lithium does on that device with screenshots of the real app:
- Desktop: the tray mini player and titles kept offline.
- Tablet: lyrics, a film playing, the remote for the TV and the server overview.
- Mobile: lyrics, Home, Search, the remote for the TV and the Downloads page.

Screenshots SHALL show several items, each with its artwork, and nothing about the capturing machine.

#### Scenario: A visitor reads the Tablet page
- **WHEN** a visitor opens `/devices/tablet/`
- **THEN** they see the album, the player on its side, lyrics, a film and the server overview in a tablet frame, and the remote diagram

### Requirement: Device pages say how to start and what each device does
Each device page SHALL end with three get-started steps that link to the docs, and with a table comparing what Desktop, Tablet and Mobile do, the current device highlighted. The Desktop page SHALL also show the desktop download buttons and the keyboard shortcuts.

#### Scenario: A visitor wants to start on a phone
- **WHEN** a visitor reaches the end of `/devices/mobile/`
- **THEN** the steps say to run a server, open its address on the phone and add it to the home screen, each step linking to its guide

#### Scenario: A visitor compares devices
- **WHEN** a visitor reads the "Which device does what" table
- **THEN** it shows that only the desktop runs the server and that phones manage only status, requests and downloads
