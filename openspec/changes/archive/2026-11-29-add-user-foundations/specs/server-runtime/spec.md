## MODIFIED Requirements

### Requirement: Stable server identity
On first start the server SHALL generate and persist:
- a unique server ID (UUID);
- a display name (default: the machine's hostname);
- an Ed25519 keypair, stored in `identity.key` in the data directory and readable only by its owner.

All three SHALL stay the same across restarts. The public key, shown as z-base-32, SHALL identify the server to other servers. A key file that cannot be read SHALL stop startup with an error rather than be replaced. The owner and admins SHALL be able to rename the server through `PUT /api/v1/settings/server`.

#### Scenario: Identity survives restart
- **WHEN** the server is restarted with the same data directory
- **THEN** it reports the same server ID and public key as before

#### Scenario: Different data directories
- **WHEN** two servers start with different data directories
- **THEN** they report different server IDs and public keys

#### Scenario: Corrupt key file
- **WHEN** `identity.key` exists but has the wrong size
- **THEN** startup fails with an error naming the file
