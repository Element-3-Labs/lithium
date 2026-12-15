## ADDED Requirements

### Requirement: Nothing hidden
Every setting SHALL have a working default, and every option SHALL show: there is no "Advanced" switch. Server paths, ids, provider ids and expert fields SHALL show below the everyday settings, in muted text. Copy SHALL use plain words ("folder", "posters", "can see") instead of technical terms. Remote access SHALL keep its parts in one card: the switch, its status, the relay and the public name.

#### Scenario: Nothing to turn on
- **WHEN** someone opens Settings or a server's settings
- **THEN** no "Advanced settings" switch shows, and expert fields (such as an indexer's options or the relay) are there

#### Scenario: Remote access in one place
- **WHEN** an admin opens the server's settings
- **THEN** the Remote access card holds the relay and the Public name, and says a public name only helps find the server

## REMOVED Requirements

### Requirement: Simple by default
**Reason**: The "Advanced" switch hid options people needed; everything now shows.
**Migration**: See "Nothing hidden". The stored `advanced` preference stays on the server for older apps and is no longer read.
