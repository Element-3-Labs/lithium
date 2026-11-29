## MODIFIED Requirements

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
