## Why

PRD G8 and federation.md: an owner shares libraries with a friend who runs their own Lithium server. The friend keeps their own account and apps, and sees the shared server next to their own. Household invites, remote account kinds and remote access over iroh exist; redeeming an invite server-to-server and the friend's list of connections are missing.

## What Changes

- **Friend links.** Invites also give a friend link `lithium://join/<server>/<code>`. `<server>` is the verified public name when there is one, else the server key.
- **Host side.** `POST /api/v1/federation/join` accepts only requests arriving over iroh: the caller's key comes from the QUIC handshake, never from the body. The calling server presents the code and its user's `uid`, display name and server name. Lithium then:
  - claims the invite (single use, expiry, throttled per code);
  - creates or reuses the remote account for (server key, uid), always role `user`;
  - grants the invite's libraries;
  - returns an access token bound to that account.

  Admin invites can't be redeemed by another server.
- **Home side.** Every local user has **connections**:
  - `POST /api/v1/connections {link}` resolves the server (key, or public name through DNS), dials it over iroh, redeems the code for the signed-in user, and stores the connection: server key, names and token.
  - `GET /api/v1/connections` lists them for the user's apps, which then talk to that server directly, with the token.
  - `POST /api/v1/connections/{id}/check` verifies the token. It marks the connection revoked on `401`, and refreshes the user's display name there.
  - `DELETE` signs out remotely (best effort) and forgets the connection.
- **UI:**
  - the invite dialog shows the household link and the friend link;
  - Settings → "Shared with me" lets anyone paste a friend link and see their connections.

Non-goals:
- browsing a friend's libraries in the web UI (apps do it, M2);
- relaying traffic through the home server;
- invites carrying admin rights across servers.

## Capabilities

### New Capabilities
- `friend-invites`: server-to-server invite redemption and connections.

### Modified Capabilities
- `invites`: invites also carry a friend link.

## Impact

- Migration 0024: `connections`.
- New `api::federation` (join, connections).
- `remote::Remote`: an address book of known peer addresses (direct dialing in tests and after a first contact).
- Invite response: `friend_link`.
- UI: InviteDialog, `/settings/connections`.
