## ADDED Requirements

### Requirement: Server updates wait for people watching
While anything plays on the server, `POST /api/v1/server/update` SHALL answer `waiting` with who plays what, and the update SHALL install once nothing plays any more. With `now=true` it SHALL install at once. About SHALL name who it waits for, link what they watch, and offer "Update now".

#### Scenario: Someone watches
- **WHEN** an admin, or an agent, updates the server while someone watches an episode
- **THEN** the server doesn't restart until they're done, and About says who it waits for

#### Scenario: Update now
- **WHEN** the admin chooses Update now
- **THEN** the server installs the update and restarts at once
