## ADDED Requirements

### Requirement: Message for when the server is unavailable
Owners and admins SHALL be able to set, through `PUT /api/v1/settings/server`, a message for when the server can't be reached (`unavailable_message`): trimmed, at most 280 characters, empty for none. `GET /api/v1/me` SHALL return it to every signed-in person, and a change SHALL be announced to open apps with a `server.changed` event, so clients keep a copy to show while the server is down.

#### Scenario: Set and read
- **WHEN** an admin sets the message and a user then asks `GET /api/v1/me`
- **THEN** the user's answer carries the message

#### Scenario: Too long
- **WHEN** the message is longer than 280 characters
- **THEN** the server answers `400` and keeps the previous one

#### Scenario: Not an admin
- **WHEN** a user who isn't an owner or admin tries to set it
- **THEN** the server answers `403`
