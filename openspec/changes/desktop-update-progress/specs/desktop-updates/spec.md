## ADDED Requirements

### Requirement: Update progress
While the desktop app installs an update, it SHALL show the download's progress (percent and sizes, or the size received when the total is unknown), then that it is installing, and on failure SHALL say why and offer to try again.

#### Scenario: Downloading
- **WHEN** someone chooses "Install and restart" and 31 MB of a 74 MB update have arrived
- **THEN** the update note shows a progress bar at 41% and "41% · 31 MB of 74 MB"

#### Scenario: A failed download
- **WHEN** the download fails
- **THEN** the note says the update couldn't be installed, with the reason, and offers "Try again"
