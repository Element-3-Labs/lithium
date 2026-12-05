## ADDED Requirements

### Requirement: Plex reads every library
A Plex connection's sync SHALL read every library of the Plex server, with no setting to leave some out. A `sections` value stored by an earlier version SHALL be ignored.

#### Scenario: A library added at Plex later
- **WHEN** a library is added on the Plex server after the connection was made
- **THEN** the next sync reads its watch state, ratings and collections like the others

#### Scenario: An old choice of libraries
- **WHEN** a connection's stored options still list `sections`
- **THEN** the sync reads every library anyway
