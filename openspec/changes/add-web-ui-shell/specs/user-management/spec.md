# Spec Delta

## MODIFIED Requirements

### Requirement: Update accounts
`PATCH /api/v1/users/{id}` SHALL change any of: display name, role (`admin`/`user`), password. Changing the password SHALL revoke all of that account's sessions. Admins SHALL NOT modify the owner (`403`). Nobody SHALL change the owner's role or assign `owner` (`400`). `PATCH /api/v1/me` SHALL let any user change their own display name and their UI preferences: `advanced` (show expert details) and `setup_dismissed` (checklist hidden). Preferences SHALL be stored with the account and returned on every user response.

#### Scenario: Admin cannot edit the owner
- **WHEN** an admin patches the owner's display name
- **THEN** the server responds `403`

#### Scenario: Password reset signs the account out
- **WHEN** the owner resets `kid`'s password
- **THEN** `kid`'s existing tokens are rejected

#### Scenario: Preferences follow the user
- **WHEN** a user turns on `advanced` from their laptop and later signs in on the TV
- **THEN** the TV session reports `advanced` as on
