## ADDED Requirements

### Requirement: Check for updates on demand
The Server app SHALL check for updates at launch and every hour. Its Settings SHALL show "Lithium <version>" with a "Check for updates" button and the answer: up to date, the version ready to install, or why the check failed. When no update waits, the tray menu SHALL offer "Check for Updates…", which opens Settings and checks. An update found on demand SHALL install like one found on schedule: when nothing plays or converts if automatic updates are on, otherwise from "Install and restart".

#### Scenario: Check from Settings
- **WHEN** the person presses "Check for updates" and 0.5.1 is out
- **THEN** the row reads "Lithium 0.5.1 is ready to install." and the window offers "Install and restart"

#### Scenario: Automatic updates on
- **WHEN** a check on demand finds an update and automatic updates are on
- **THEN** the update installs at the next quiet moment, without waiting for the hourly check
