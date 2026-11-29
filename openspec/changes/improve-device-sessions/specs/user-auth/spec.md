## ADDED Requirements

### Requirement: Recognisable device sessions
When a sign-in, setup, invite acceptance or profile switch gives no device name, the session SHALL be named from the User-Agent, as "<browser> on <system>" (for example "Chrome on macOS").

When a request that creates a session carries a valid session of the same account, that older session SHALL be removed.

Sessions unused for 90 days SHALL expire: they are rejected with `401` and removed.

`DELETE /api/v1/me/devices` SHALL revoke every session of the account except the current one.

#### Scenario: Signing in again in the same browser
- **WHEN** a browser that still has a session for alex signs in as alex again
- **THEN** alex has one session for that browser, not two

#### Scenario: Idle session
- **WHEN** a session was last used 91 days ago
- **THEN** using it responds `401`, and it no longer appears among the devices
