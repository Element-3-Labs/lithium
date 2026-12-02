## ADDED Requirements

### Requirement: Requesting a code
`POST /api/v1/auth/email-code` with a username or email and a purpose (sign in, or reset the password) SHALL answer `202` with a request id and the same message whether or not the account exists or has a verified email. When it does, the server SHALL email a 6-digit code to the verified address, valid 10 minutes and single use, stored only hashed. A newer code for the same account SHALL replace the older one.

#### Scenario: No account
- **WHEN** someone asks a code for "nobody"
- **THEN** the reply is `202` with the same message as for a real account, and no email is sent

#### Scenario: Unverified email
- **WHEN** an account's email isn't verified
- **THEN** no code is sent, and the reply is the same `202`

### Requirement: Using a code
`POST /api/v1/auth/email-code/verify` with the request id and the code SHALL, for sign-in, create a device session and answer like `/auth/login`. For a password reset it SHALL answer with a short-lived grant that `POST /api/v1/auth/password-reset` takes with a new password; that SHALL set the password, sign out every other session of the account and sign this device in. After 5 wrong codes the request SHALL stop working. Wrong codes SHALL count as failed sign-ins.

#### Scenario: Signed in by code
- **WHEN** someone enters the right code within 10 minutes
- **THEN** they're signed in, and the same code fails if used again

#### Scenario: Guessing
- **WHEN** 5 wrong codes are entered for one request
- **THEN** the right code no longer works for it

#### Scenario: Forgot password
- **WHEN** someone resets their password with a code
- **THEN** the new password works, and their other devices are signed out

### Requirement: Send limits
An account SHALL receive at most 3 codes in 15 minutes, and an IP address SHALL request at most 10 in 15 minutes; beyond that the server SHALL answer `429` with `Retry-After` and send nothing.

#### Scenario: Email bombing
- **WHEN** someone requests a 4th code for one account within 15 minutes
- **THEN** the server answers `429`, and no email is sent

### Requirement: Verified emails
Changing one's own email SHALL send a code to the new address, keep the old verified address until the code is entered, and mark the new one verified once it is. An email set by an admin SHALL count as verified. Emails present before this change SHALL start unverified, and Settings SHALL offer to verify them.

#### Scenario: Changing my email
- **WHEN** a person changes their email and enters the code sent to the new address
- **THEN** the new address is verified and the old one is no longer used
