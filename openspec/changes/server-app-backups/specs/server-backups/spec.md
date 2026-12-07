## ADDED Requirements

### Requirement: The managing app can use backups
Every backup and restore endpoint SHALL also accept the app that manages the server (the Lithium Server app): a request from this computer (a loopback peer) carrying the per-launch manager secret as its bearer token. It SHALL be treated as the owner for these endpoints only. A request with that secret from another computer, through remote access, or to any other endpoint SHALL NOT be accepted on its strength.

#### Scenario: The app lists backups
- **WHEN** the Lithium Server app asks `GET /api/v1/server/backups` from this computer with the manager secret
- **THEN** it gets the list

#### Scenario: Secret from elsewhere
- **WHEN** a request carries the manager secret but comes from another computer
- **THEN** the backup endpoints answer `401`, as for an unknown token
