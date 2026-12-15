## ADDED Requirements

### Requirement: Activity log
The server SHALL keep, for 90 days, a log of sign-ins (with the device), failed sign-ins (with the name tried), and the successful changes people make to settings, users, invites, server links, libraries, matches, downloads, Wanted and requests, each with who did it, when, and what it acted on by name. Plays SHALL appear in the log from the plays the server records. `GET /api/v1/server/activity-log` SHALL return the log to owners and admins only, newest first, 100 lines at a time, filtered by kind and by person. The web UI SHALL show it on the server's Activity log page, by day, with a title played linking to its page.

#### Scenario: A deletion names what it deleted
- **WHEN** an admin deletes the user mia
- **THEN** the log's newest line says the admin deleted user mia, and mia's earlier lines remain without her account's id

#### Scenario: A failed sign-in
- **WHEN** someone signs in as alex with a wrong password
- **THEN** the log has a sign-in line "Failed to sign in" for alex

#### Scenario: Only admins read it
- **WHEN** a user who isn't an admin asks for the log
- **THEN** the server answers 403
