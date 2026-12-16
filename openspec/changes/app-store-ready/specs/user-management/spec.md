## ADDED Requirements

### Requirement: People delete their own account
`DELETE /api/v1/me` with the account's password SHALL delete the account, its profiles and what they hold, and sign them out everywhere (`204`). A wrong password, an API token, a profile and a friend's account from another server SHALL get `403`. The owner SHALL get `400`. Settings → Account SHALL offer it as "Delete my account" in every app; for the owner it SHALL say that their account goes with the server, and how.

#### Scenario: Someone leaves
- **WHEN** Lee presses Delete my account and gives their password
- **THEN** their account and profiles are gone, their devices are signed out and their sign-in no longer works
- **AND** the activity log says "Deleted their account"

#### Scenario: A wrong password
- **WHEN** the password is wrong
- **THEN** nothing is deleted and the dialog says so
