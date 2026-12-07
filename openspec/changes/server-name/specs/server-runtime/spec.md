## ADDED Requirements

### Requirement: Name from the command line
`lithium-server name` SHALL print the server's name and exit. `lithium-server name <new name>` SHALL rename the server and exit, without starting it. Both SHALL use the same data folder as a start with the same `--data-dir`, `--config`, `LITHIUM_*` variables and config file, and SHALL work whether the server is running or not. A new name SHALL be trimmed and SHALL be 1 to 100 characters, as in the web settings. Anything else SHALL be refused with a message and a non-zero exit, leaving the name unchanged. A data folder with no server yet SHALL get its identity created first, so the name is kept at the first start.

#### Scenario: Rename a stopped server
- **WHEN** the server is stopped and `lithium-server name "Living room" --data-dir /srv/lithium` runs
- **THEN** it prints the new name and exits with status 0
- **AND** the next start reports "Living room" as the server's name

#### Scenario: Rename a running server
- **WHEN** the server runs and `lithium-server name "Living room"` runs with the same data folder
- **THEN** `/api/v1/health` reports "Living room" without a restart

#### Scenario: Read the name
- **WHEN** `lithium-server name` runs with no new name
- **THEN** it prints the current name and changes nothing

#### Scenario: Empty name
- **WHEN** `lithium-server name "   "` runs
- **THEN** it exits with a non-zero status and says the name must be 1 to 100 characters
- **AND** the name is unchanged
