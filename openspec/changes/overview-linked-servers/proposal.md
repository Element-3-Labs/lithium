## Why
An admin has to open Settings → Linked servers to see whether the servers they are linked to are up. The overview is where a server's state is checked at a glance.

## What Changes
- The overview's Status tab gets a "Linked servers" panel when the server has links:
  - **Shows titles from:** each server this one shows titles from, with its state (linked, not reachable now, removed by its admin), the last check, and how many titles it shows here;
  - **Linked to this server:** each server linked to this one, with its streams playing now and how many libraries it sees.
- Each name opens Settings → Linked servers.

## Capabilities
### Modified Capabilities
- `server-overview`: a Linked servers panel on the Status tab.

## Impact
- `apps/web/src/components/overview/LinkedServers.tsx` (new), `apps/web/src/pages/server/[key]/index.tsx`.
- The existing `GET /api/v1/linked-servers` and `GET /api/v1/server-links`; no server change.
- e2e: `apps/web/tests/e2e/linked-servers.mjs`.
