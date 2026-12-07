## MODIFIED Requirements

### Requirement: Roles
Every account SHALL have exactly one role: `owner`, `admin` or `user`. First-run setup SHALL create the first owner. A server MAY have several owners and SHALL always have at least one: any change that would leave no owner SHALL be refused and change nothing, also when two such changes arrive at the same time. The owners and admins SHALL be able to manage accounts within the rules below; users SHALL only manage their own profile, password and devices. Actions reserved to the owner SHALL be open to every owner.

#### Scenario: User cannot list accounts
- **WHEN** a `user` calls `GET /api/v1/users`
- **THEN** the server responds `403`

#### Scenario: Two owners
- **WHEN** the owner makes `olivier` an owner
- **THEN** both accounts are owners, and `olivier` can do everything the first owner can

#### Scenario: Never without an owner
- **WHEN** the only two owners each demote the other at the same moment
- **THEN** one change applies, the other is refused with `400`, and one owner remains

### Requirement: Create accounts
`POST /api/v1/users` with username, display name, password and role (`owner`, `admin` or `user`, default `user`) SHALL create an account (`201`), following the credential rules. Only an owner SHALL be able to create an owner; an admin requesting role `owner` SHALL get `403`.

#### Scenario: Owner adds a household member
- **WHEN** the owner creates `kid` with role `user`
- **THEN** the server responds `201` and `kid` can sign in

#### Scenario: Admin cannot create an owner
- **WHEN** an admin creates an account with role `owner`
- **THEN** the server responds `403` and no account is created

### Requirement: Update accounts
`PATCH /api/v1/users/{id}` SHALL change any of: display name, role (`owner`/`admin`/`user`), password. Changing the password SHALL revoke all of that account's sessions. A role change SHALL apply to the account's next request, on every device.

The following SHALL be refused:
- Admins modifying an owner, or setting role `owner`: `403`.
- Demoting the last owner, including oneself: `400`.
- Setting a password or a role on a `remote` account: `400`.

An owner MAY change their own role while another owner remains. An admin MAY NOT change their own role.

`PATCH /api/v1/me` SHALL let any user change their own display name and their UI preferences:
- `advanced` (show expert details);
- `setup_dismissed` (checklist hidden).

Preferences SHALL be stored with the account and returned on every user response.

#### Scenario: Admin cannot edit the owner
- **WHEN** an admin patches an owner's display name
- **THEN** the server responds `403`

#### Scenario: Owner promotes an admin
- **WHEN** an owner sets role `owner` on the admin `olivier`
- **THEN** the server responds `200` and `olivier`'s next request is an owner's

#### Scenario: The last owner keeps the role
- **WHEN** the only owner sets their own role to `admin`
- **THEN** the server responds `400` and they are still an owner

#### Scenario: An owner steps down
- **WHEN** one of two owners sets their own role to `admin`
- **THEN** the server responds `200`, and one owner remains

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
`DELETE /api/v1/users/{id}` SHALL delete the account and all its sessions (`204`). The following SHALL respond and change nothing:
- Deleting one's own account: `400`.
- An admin deleting an owner: `403`.
- Deleting the last owner: `400`.

An owner MAY delete another owner while another owner remains.

The users page SHALL say, without hover, why an account can't be removed: it is the person's own account, or the only owner.

#### Scenario: Owner is protected
- **WHEN** an admin deletes an owner
- **THEN** the server responds `403` and the owner still exists

#### Scenario: The last owner stays
- **WHEN** the only owner is deleted by any account
- **THEN** the server responds `400` (or `403` for an admin) and the owner still exists

#### Scenario: An owner removes another owner
- **WHEN** one of two owners deletes the other
- **THEN** the server responds `204` and one owner remains

#### Scenario: Deleted user is signed out
- **WHEN** the owner deletes `kid`
- **THEN** `kid`'s tokens are rejected with `401`
