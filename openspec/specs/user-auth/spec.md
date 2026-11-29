# user-auth Specification

## Purpose
Controls who can use the Lithium API: first-run creation of the owner account, sign-in with device sessions, sign-out and revocation, password changes, and default-deny access to every endpoint that is not explicitly public.

## Requirements

### Requirement: First-run owner setup
While no account exists, `GET /api/v1/setup` SHALL report `{"needs_setup": true}` and `POST /api/v1/setup` with a username, display name and password SHALL create the **owner** account and sign it in (same response as sign-in). Once any account exists, `GET /api/v1/setup` SHALL report `false` and `POST /api/v1/setup` SHALL respond `409`. Two concurrent setup requests SHALL create at most one owner.

#### Scenario: Fresh server
- **WHEN** a client calls `POST /api/v1/setup` on a server with no accounts
- **THEN** the owner account is created and the response contains a device token and the user

#### Scenario: Setup already done
- **WHEN** an account exists and a client calls `POST /api/v1/setup`
- **THEN** the server responds `409` and creates nothing

### Requirement: Credential rules
Usernames SHALL be 1 to 64 characters from letters, digits, `.`, `_` and `-`, and unique regardless of letter case. Passwords SHALL be 8 to 1024 characters. Invalid input SHALL be rejected with `400` and a detail naming the field. Passwords SHALL be stored only as Argon2id hashes.

#### Scenario: Short password
- **WHEN** setup or account creation uses a 7-character password
- **THEN** the server responds `400` with a detail mentioning the password

#### Scenario: Case-insensitive duplicate
- **WHEN** an account `Alice` exists and another account `alice` is created
- **THEN** the server responds `409`

### Requirement: Sign-in with device sessions
`POST /api/v1/auth/login` with valid credentials and an optional device name SHALL create a device session. It SHALL respond `200` with an opaque token and the user.

The response SHALL also set an HttpOnly, SameSite=Strict session cookie carrying the same token. Only `local` accounts SHALL be able to sign in with a password.

Wrong credentials, and any sign-in attempt for a `remote` account, SHALL respond `401` with the same body as an unknown username. The server SHALL store only a hash of each token.

#### Scenario: Successful sign-in
- **WHEN** a client signs in with a correct username and password
- **THEN** it receives `200`, a token, the user, and a `Set-Cookie` header with `HttpOnly` and `SameSite=Strict`

#### Scenario: Unknown user and wrong password look the same
- **WHEN** a client signs in once with an unknown username and once with a wrong password
- **THEN** both responses are `401` with identical bodies

#### Scenario: Remote accounts have no password
- **WHEN** someone tries to sign in with the username of a remote account
- **THEN** the server responds `401`

### Requirement: Authenticated requests
A request SHALL be authenticated by `Authorization: Bearer <token>` or by the session cookie. The authenticated user SHALL be available at `GET /api/v1/me`. A revoked, unknown or malformed token SHALL be treated as absent.

#### Scenario: Bearer token
- **WHEN** a client calls `GET /api/v1/me` with a valid bearer token
- **THEN** it receives `200` with its own user

#### Scenario: Cookie session
- **WHEN** a browser calls `GET /api/v1/me` with only the session cookie
- **THEN** it receives `200` with its own user

### Requirement: Default-deny API access
Every `/api/v1` endpoint SHALL require authentication except: `GET /api/v1/health`, `GET /api/v1/openapi.json`, `GET` and `POST /api/v1/setup`, and `POST /api/v1/auth/login`. Unauthenticated calls to any other endpoint, including the `/api/v1/events` WebSocket, SHALL respond `401` in the standard error format. Authenticated calls without the required role SHALL respond `403`.

#### Scenario: Events need authentication
- **WHEN** a client opens `/api/v1/events` without a token or cookie
- **THEN** the server responds `401` and does not upgrade the connection

#### Scenario: Public health
- **WHEN** an unauthenticated client calls `GET /api/v1/health`
- **THEN** it receives `200`

### Requirement: Sign-out and device management
`POST /api/v1/auth/logout` SHALL revoke the current session and clear the cookie. `GET /api/v1/me/devices` SHALL list the user's sessions (id, name, created, last used, and which one is current). `DELETE /api/v1/me/devices/{id}` SHALL revoke one of the user's own sessions; another user's session id SHALL respond `404`.

#### Scenario: Token stops working after sign-out
- **WHEN** a client signs out and then calls `GET /api/v1/me` with the same token
- **THEN** it receives `401`

#### Scenario: Revoke another device
- **WHEN** a user revokes their TV's session from the web UI
- **THEN** the TV's token is rejected with `401` on its next request

### Requirement: Password change
`PUT /api/v1/me/password` with the current password and a new valid password SHALL update the password and revoke all of the user's other sessions, keeping the current one. A wrong current password SHALL respond `403`.

#### Scenario: Other sessions are signed out
- **WHEN** a user signed in on two devices changes their password on one
- **THEN** the other device's token is rejected and the current one still works

### Requirement: Sign-in throttling
After 10 failed sign-ins for the same username within 15 minutes, further sign-in attempts for that username SHALL respond `429` with a `Retry-After` header until the window passes, even with the correct password. A successful sign-in SHALL reset the counter.

#### Scenario: Brute force is throttled
- **WHEN** 10 wrong passwords are tried for `alice` and an 11th attempt uses the correct password
- **THEN** the 11th attempt responds `429` with `Retry-After`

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
