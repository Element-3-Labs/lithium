## ADDED Requirements

### Requirement: Checks for updates on open, hourly and on demand
The desktop app SHALL look for a newer release when its page opens and every hour after, and SHALL offer one it finds in a lasting note with "Install and restart". An hourly check SHALL NOT offer again a version it already offered. Nothing SHALL install without the person's choice.

#### Scenario: Left open in the tray
- **WHEN** the app has been open for over an hour and a newer release is published
- **THEN** the next hourly check offers it

#### Scenario: Up to date on open
- **WHEN** the app opens and no newer release exists
- **THEN** nothing is shown

### Requirement: Check for updates in Settings and the tray
Settings › Devices SHALL show an "Updates" card with the app's version and a "Check for updates" button. A check SHALL say Lithium is up to date, name the newer version (and offer it), or say why it failed. The tray menu SHALL have "Check for Updates…", whose answer shows in a note.

#### Scenario: Newer version on demand
- **WHEN** the person presses "Check for updates" and 0.6.0 is out
- **THEN** the card reads "Lithium 0.6.0 is available.", its summary reads "Version <current> · 0.6.0 available", and a note offers "Install and restart"

#### Scenario: Failed check
- **WHEN** the check can't reach the release feed
- **THEN** the card says "Couldn’t check for updates" with the reason
