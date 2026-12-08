# Spec Delta

## MODIFIED Requirements

### Requirement: Profile PIN
A local account that isn't a profile SHALL be able to set a PIN of 4 to 8 digits with `PUT /api/v1/me/pin`, and remove it with `DELETE /api/v1/me/pin`. Both require the account password; a wrong password, or a profile, responds `403`. The PIN guards opening the account from one of its profiles, and is stamped as `setting:pin` so the holder's other servers ask for it too.

Admins SHALL be able to set or clear a PIN through `PATCH /api/v1/users/{id}`. Only a hash SHALL be stored. Account responses SHALL include `has_pin`.

#### Scenario: PIN needs the password
- **WHEN** a user sets a PIN with a wrong password
- **THEN** the server responds `403` and no PIN is set

## REMOVED Requirements

### Requirement: Profile switching
**Reason**: Switching between unrelated accounts with a PIN is replaced by profiles of an account.
**Migration**: Use `GET /api/v1/me/profiles` and `POST /api/v1/me/profiles/{uid}/session` (account-profiles).
