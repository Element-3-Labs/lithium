## Why

PRD G7 and §9: apps reach the server from anywhere with no port forwarding and no Lithium-run service, peer to peer over iroh, dialed by the server's key. This is also the transport for friend invites between servers (next change). The server already has its Ed25519 key (`identity.key`), made to double as the iroh node key.

## What Changes

- **An iroh endpoint** started with the server, using `identity.key`. The node ID is the server key already shown in Settings → Server.
  - Connections use QUIC with NAT hole punching.
  - n0's public relays are the fallback. A self-hosted relay URL can be set under Advanced.
  - iroh's port mapper asks the router for a direct port (UPnP-IGD, NAT-PMP, PCP).
  - The endpoint publishes its addresses for its node ID through iroh's DNS (pkarr), so it can be dialed by key alone.
- **The same HTTP API over iroh** (ALPN `lithium/1`): each bi-directional stream carries an HTTP/1.1 connection served by the same router. Auth is unchanged (bearer tokens). The verified key of the calling node travels with each request, for server-to-server features.
- **Remote access is on by default and can be turned off.**
  - `GET /api/v1/remote` returns: on or off, node ID, home relay, direct addresses, and whether the port mapper got a mapping.
  - `PUT /api/v1/settings/remote` takes: on or off, and a custom relay URL.
  - The endpoint restarts on change.
- **Server-to-server client.** `Remote::request(peer, request)` sends an HTTP request to another Lithium server over iroh. Friend invites use it next.
- **UI:** a "Remote access" section in Settings → Server shows the status and the toggle, with the relay under Advanced.
- **MSRV** goes from 1.85 to 1.91 (iroh 1.5).

Non-goals:
- friend invites and connections (`add-friend-invites`);
- HTTPS on the LAN;
- browser access over iroh (browsers can't dial iroh; apps do).

## Capabilities

### New Capabilities
- `remote-access`: iroh endpoint, API over iroh, status and settings, server-to-server requests.

### Modified Capabilities
None.

## Impact

- New dependencies: `iroh` 1.5, `hyper` (server and client, http1), `hyper-util`.
- New `remote` module, `AppState.remote`, started in `run_until` and closed at shutdown.
- API: `/remote`, `/settings/remote`.
- UI: Settings → Server.
