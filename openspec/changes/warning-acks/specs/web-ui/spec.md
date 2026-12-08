## MODIFIED Requirements

### Requirement: Warnings banner on Home
Home SHALL show owners and admins a banner listing their servers' warnings, one line each, linking to the settings page that fixes it, with the server's name when several servers are in use. Each line SHALL have a "Got it" button that hides the warning for this person (see Server warnings). Without warnings, or for other users, no banner SHALL show.

#### Scenario: A warning on Home
- **WHEN** an admin opens Home and their server's public name isn't verified
- **THEN** a banner says so and its link opens the server's Name and access settings

#### Scenario: Got it
- **WHEN** the admin presses Got it on that line
- **THEN** the line leaves the banner, and stays gone after reloading Home

#### Scenario: Not for users
- **WHEN** a user who isn't an admin opens Home
- **THEN** no warnings banner shows
