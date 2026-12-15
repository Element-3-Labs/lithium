## ADDED Requirements

### Requirement: Follow an artist from their page
An artist's page SHALL offer admins a "Monitored" switch when the artist is matched to MusicBrainz.
Turned on, the artist SHALL be followed (their new albums join the wanted list) and listed under
"Monitored artists" on the Wanted page; turned off there or on the artist's page, it SHALL stop.

#### Scenario: Following Daft Punk
- **WHEN** an admin turns on Monitored on Daft Punk's page
- **THEN** the Wanted page's Music tab lists Daft Punk under Monitored artists

#### Scenario: Unfollowing from the Wanted page
- **WHEN** the admin stops monitoring Daft Punk from the Wanted page
- **THEN** Daft Punk's page shows Monitored off
