## MODIFIED Requirements

### Requirement: Email
Accounts SHALL have an optional email, set through `PATCH /api/v1/me` or `PATCH /api/v1/users/{id}` (admins). An empty string SHALL clear it.

The email SHALL be validated: at most 254 characters, one `@`, no spaces, a dot in the domain. It SHALL be unique on the server, ignoring case (`409` otherwise). Remote accounts SHALL NOT have one (`400`).

The email SHALL be returned only to the account itself and to admins, with whether it is verified. A person changing their own email SHALL verify the new address with a code before it is used; an email set by an admin SHALL count as verified.

#### Scenario: Email taken
- **WHEN** a user sets an email that another account uses with different capitals
- **THEN** the server responds `409`

#### Scenario: Unverified until confirmed
- **WHEN** a person changes their own email and hasn't entered the code yet
- **THEN** their account still uses the old verified address
