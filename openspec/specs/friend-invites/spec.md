# friend-invites Specification

## Purpose
TBD - created by archiving change add-friend-invites. Update Purpose after archive.

## Requirements

### Requirement: Server-to-server redemption
A server SHALL accept friend invite redemption only over an iroh connection. The caller's server key SHALL come from the connection handshake. Redeeming SHALL:
- claim the invite once;
- create or reuse the remote account for (caller key, person uid), always role `user`;
- grant the invite's libraries;
- return a token for that account.

Admin invites SHALL be refused.

#### Scenario: Friend joins
- **WHEN** Adam's server redeems Den's invite for Adam over iroh
- **THEN** Den has a remote user Adam with the invite's libraries, and Adam's server gets a token for it

#### Scenario: Over plain HTTP
- **WHEN** someone posts the redemption over Den's HTTP port
- **THEN** Den responds `403`

#### Scenario: Reused code
- **WHEN** a second server presents the same code
- **THEN** it gets `409`

### Requirement: Connections
Local users SHALL add a connection from a friend link. Their server SHALL resolve the target (key or verified public name), redeem the invite for them, and store the server's key, names and token. Users SHALL list, check and remove their connections. A check SHALL mark the connection revoked when the other server refuses the token.

#### Scenario: Revoked
- **WHEN** Den's owner removes Adam's remote account, and Adam's server checks the connection
- **THEN** the connection shows as revoked

### Requirement: Friend link
New invites SHALL include a friend link naming the server by its verified public name, or else its key.

#### Scenario: No domain
- **WHEN** a server without a verified public name creates an invite
- **THEN** the friend link contains the server key
