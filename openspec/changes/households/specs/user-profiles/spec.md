# Spec Delta

## MODIFIED Requirements

### Requirement: Profile switching
`GET /api/v1/profiles` SHALL list the local accounts that can be switched to on a shared device: those with a PIN, and kids profiles. When the caller is a person of a household, it SHALL list only the other people of that household; when the caller is in no household, only accounts in no household. For each it SHALL return the id, display name, avatar URL and `has_pin`, and never emails. Only local accounts may call it; others get `403`.

`POST /api/v1/auth/switch` with a `user_id` and the PIN, from a signed-in local session, SHALL:
- check that the target is switchable, and in the caller's household (or both in none);
- verify the PIN;
- replace the caller's device session with a new session for the target, returned like sign-in, cookie included.

A non-switchable target or a wrong PIN SHALL respond `401` and leave the caller signed in. After 10 wrong PINs for one account within 15 minutes, switching to it SHALL respond `429`.

#### Scenario: Switch on the TV
- **WHEN** a signed-in device switches to Sam with Sam's PIN
- **THEN** it receives a session for Sam, and the previous token is rejected

#### Scenario: No PIN, no switching
- **WHEN** a device tries to switch to an account without a PIN
- **THEN** the server responds `401`

#### Scenario: Not another household's profile
- **WHEN** a person of household A lists profiles on a server that also has household B
- **THEN** none of B's people are listed, and switching to one responds `401`
