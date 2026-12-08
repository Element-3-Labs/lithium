## ADDED Requirements

### Requirement: Server warnings
The server SHALL list, to owners and admins only, the conditions that need fixing: its public name not verified (missing, mismatch or unreachable), the last backup failed or backups kept on its own disk while backups are scheduled, an enabled indexer, an app connection or an enabled server channel whose last attempt failed, subtitle languages without an OpenSubtitles key, and a network share offline. Each warning SHALL carry a kind, a sentence and the settings page that fixes it. Other users SHALL get 403.

#### Scenario: Public name not verified
- **WHEN** the server has a public name whose DNS record is missing
- **THEN** its warnings include a `public_name` warning pointing to `/settings/server`

#### Scenario: Nothing to fix
- **WHEN** nothing above applies
- **THEN** its warnings are empty

#### Scenario: Not an admin
- **WHEN** a user who is neither owner nor admin asks for the warnings
- **THEN** the server answers 403
