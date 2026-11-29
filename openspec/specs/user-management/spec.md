# user-management Specification

## Purpose
Defines account roles and who may create, view, change and delete accounts, so a household can share one server while the owner stays in control.

## Requirements

### Requirement: Roles
Every account SHALL have exactly one role: `owner`, `admin` or `user`. There SHALL be exactly one owner, created by first-run setup. The owner and admins SHALL be able to manage accounts; users SHALL only manage their own profile, password and devices.

#### Scenario: User cannot list accounts
- **WHEN** a `user` calls `GET /api/v1/users`
- **THEN** the server responds `403`

### Requirement: List and read accounts
`GET /api/v1/users` and `GET /api/v1/users/{id}` SHALL return accounts (id, username, display name, role, created time) to the owner and admins, never password hashes or tokens. An unknown id SHALL respond `404`.

#### Scenario: Admin lists accounts
- **WHEN** an admin calls `GET /api/v1/users`
- **THEN** the response lists every account without any password or token data

### Requirement: Create accounts
`POST /api/v1/users` with username, display name, password and role (`admin` or `user`, default `user`) SHALL create an account (`201`), following the credential rules. Requesting role `owner` SHALL respond `400`.

#### Scenario: Owner adds a household member
- **WHEN** the owner creates `kid` with role `user`
- **THEN** the server responds `201` and `kid` can sign in

### Requirement: Update accounts
`PATCH /api/v1/users/{id}` SHALL change any of: display name, role (`admin`/`user`), password. Changing the password SHALL revoke all of that account's sessions.

The following SHALL be refused:
- Admins modifying the owner: `403`.
- Changing the owner's role or assigning `owner`: `400`, for everyone.
- Setting a password or a role on a `remote` account: `400`.

`PATCH /api/v1/me` SHALL let any user change their own display name and their UI preferences:
- `advanced` (show expert details);
- `setup_dismissed` (checklist hidden).

Preferences SHALL be stored with the account and returned on every user response.

#### Scenario: Admin cannot edit the owner
- **WHEN** an admin patches the owner's display name
- **THEN** the server responds `403`

#### Scenario: Password reset signs the account out
- **WHEN** the owner resets `kid`'s password
- **THEN** `kid`'s existing tokens are rejected

#### Scenario: Remote accounts cannot be promoted
- **WHEN** the owner sets role `admin` on a remote account
- **THEN** the server responds `400`

#### Scenario: Preferences follow the user
- **WHEN** a user turns on `advanced` from their laptop and later signs in on the TV
- **THEN** the TV session reports `advanced` as on

### Requirement: Delete accounts
`DELETE /api/v1/users/{id}` SHALL delete the account and all its sessions (`204`). Deleting the owner account or one's own account SHALL respond `400` and change nothing.

#### Scenario: Owner is protected
- **WHEN** an admin deletes the owner
- **THEN** the server responds `400` and the owner still exists

#### Scenario: Deleted user is signed out
- **WHEN** the owner deletes `kid`
- **THEN** `kid`'s tokens are rejected with `401`

### Requirement: Account kinds and global ids
Every account SHALL have a `uid` (UUID) that never changes and is unique across servers. Every account SHALL also have a `kind`:
- `local`: the person signs in to this server with a password.
- `remote`: the person's home is another Lithium server. The account records the home server's public key, the person's uid there, and the name of their home server. It has no password and is always role `user`.

Library access, watch state and device sessions SHALL work the same for both kinds. Account responses SHALL include `uid` and `kind`.

#### Scenario: Existing accounts get ids
- **WHEN** a server with existing accounts is upgraded
- **THEN** every account has a distinct `uid`, `kind` is `local`, and sessions, library access and watch state are kept

#### Scenario: Remote account sees only its grants
- **WHEN** a remote account has access to one library
- **THEN** its library list contains only that library
