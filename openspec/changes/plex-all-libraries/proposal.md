## Why

The Plex connection let an admin choose which Plex libraries are read. Nobody needs that: the sync only copies watch state, ratings and collections, and matching titles Lithium doesn't have are skipped anyway. The choice is one more setting to understand.

## What Changes

- The Plex sync always reads every library of the Plex server, including ones added later.
- **BREAKING** `GET /api/v1/integrations/{id}/sections` and the `sections` connection option are removed; a stored `sections` value is ignored.
- The "Plex libraries" choice leaves the Plex card in Settings → Connections (and the setup guide, which shows the same card).

## Capabilities

### New Capabilities
- `app-connections`: what a Plex connection reads.

### Modified Capabilities

## Impact

`connections/plex.rs`, `api/connections.rs`, `api/mod.rs`, `tests/it/connections.rs`, the web Connections page, the generated API client.
