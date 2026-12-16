## MODIFIED Requirements

### Requirement: Safe upgrades
A new library SHALL have "Remove the older version after an upgrade" on; an existing library keeps its own choice, and the option can be turned off. With it on, Lithium SHALL delete an older file only if Lithium imported it and its size and modification time are unchanged (a file found already where a download goes is not one it imported); with it off, an upgrade SHALL be added next to the older file.

#### Scenario: On for a new library
- **WHEN** an admin creates a library
- **THEN** its "Remove the older version after an upgrade" option is on

#### Scenario: Owner's file kept
- **WHEN** an upgrade is imported for a movie whose older file the owner added
- **THEN** the older file stays, even with the option on

#### Scenario: The owner's file where a download goes
- **WHEN** a download is imported where the owner already has a file of the same name and size, then a better version is imported
- **THEN** the owner's file is kept
