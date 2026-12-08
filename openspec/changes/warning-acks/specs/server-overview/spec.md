## MODIFIED Requirements

### Requirement: Server warnings
The server SHALL list, to owners and admins only, the conditions that need fixing: its public name not verified (missing, mismatch or unreachable), the last backup failed or backups kept on its own disk while backups are scheduled, an enabled indexer, an app connection or an enabled server channel whose last attempt failed, subtitle languages without an OpenSubtitles key, and a network share offline. Each warning SHALL carry a kind, a sentence and the settings page that fixes it. Other users SHALL get 403.

An owner or admin SHALL be able to acknowledge a warning by its kind and sentence. The warnings listed to that person SHALL leave out the ones they acknowledged. An acknowledgement SHALL be dropped once its warning is no longer present, so the warning shows again if it comes back.

#### Scenario: Public name not verified
- **WHEN** the server has a public name whose DNS record is missing
- **THEN** its warnings include a `public_name` warning pointing to `/settings/server`

#### Scenario: Nothing to fix
- **WHEN** nothing above applies
- **THEN** its warnings are empty

#### Scenario: Not an admin
- **WHEN** a user who is neither owner nor admin asks for the warnings or acknowledges one
- **THEN** the server answers 403

#### Scenario: Acknowledged
- **WHEN** an owner acknowledges a failing indexer's warning
- **THEN** their warnings no longer include it, and another admin's still do

#### Scenario: The warning changes or comes back
- **WHEN** the acknowledged indexer fails for another reason, or is fixed and later fails the same way again
- **THEN** the warning is listed to the owner again
