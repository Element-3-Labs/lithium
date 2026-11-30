# invites Specification

## Purpose
TBD - created by archiving change add-user-foundations. Update Purpose after archive.

## Requirements

### Requirement: Create and manage invites
The owner and admins SHALL create invites with `POST /api/v1/invites`. An invite has:
- a role, `user` (default) or `admin`;
- the libraries to grant;
- an expiry from 1 to 30 days (default 7);
- an optional note.

The response SHALL include the invite code once. The server SHALL store only a hash of the code.

`GET /api/v1/invites` SHALL list pending (unused, unexpired) invites without codes. `DELETE /api/v1/invites/{id}` SHALL revoke one. Users SHALL get `403` on all three.

#### Scenario: Owner invites a household member
- **WHEN** the owner creates an invite for the Movies library
- **THEN** the response is `201` with a code, and the invite is listed as pending without its code

#### Scenario: Users cannot invite
- **WHEN** a `user` calls `POST /api/v1/invites`
- **THEN** the server responds `403`

### Requirement: Inspect an invite
`GET /api/v1/join/{code}` SHALL be public. It SHALL return:
- the server name;
- the inviter's display name;
- the role;
- the number of libraries;
- the expiry.

An unknown, expired or revoked code SHALL respond `404`. A used code SHALL respond `409`.

#### Scenario: Expired invite
- **WHEN** someone opens an invite after its expiry
- **THEN** the server responds `404`

### Requirement: Accept an invite
`POST /api/v1/join/{code}` SHALL be public. It takes a username, display name, password and optional device name.

It SHALL follow the credential rules and, in one transaction:
- create a local account with the invite's role;
- grant the invite's libraries;
- mark the invite used.

It SHALL then sign the new account in, like `POST /api/v1/auth/login`. A code SHALL work only once: a later accept responds `409`. A taken username SHALL respond `409` and leave the invite unused. Accept attempts SHALL be throttled like sign-ins.

#### Scenario: Household member joins
- **WHEN** someone accepts a valid invite for the Movies library
- **THEN** they are signed in, and their library list contains only Movies

#### Scenario: Invite used twice
- **WHEN** a second person accepts an already accepted invite
- **THEN** the server responds `409` and no account is created

### Requirement: Invite links for friends
An invite SHALL be usable by a household member through its web link, or by a friend's server through its friend link. Whichever is used first consumes it.

#### Scenario: One use
- **WHEN** a household member accepts an invite, and a friend's server then redeems it
- **THEN** the redemption gets `409`
