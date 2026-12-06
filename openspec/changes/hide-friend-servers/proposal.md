# Proposal

## Why

Friends' servers can be linked to yours, but no app can list or play anything through the link. Showing the friend link in invites and a "Shared with me" page offers something nobody can use. Until watching through a linked server is built, the apps shouldn't show it.

The docs also said that remote access is what friends' servers use, and read as if the apps connected through it. They don't: the apps connect by the server's address. Remote access for the apps is still to come.

## What Changes

- **Web app:**
  - remove **Settings → Shared with me**;
  - remove the friend link from the invite dialog;
  - the Remote access hint talks about the apps (coming), not friends' servers;
  - the smoke e2e checks that the friend link stays hidden.
- **Docs:**
  - "Several servers" drops the friend's-server sections;
  - away from home, networking, install, offline, MCP, household and the docs index no longer mention friends' servers, and say the apps will use remote access.
- **Website:** the sharing page, the catalog (remote access marked coming soon) and the README say the same.
- **Kept:**
  - the server's federation API and its tests;
  - Users still shows existing remote accounts ("from …"), so an admin can remove them;
  - the overview's friends count.

## Non-goals

- Removing the server code: it stays for when the feature is built.
- Making the apps use remote access.

## Capabilities

### Modified Capabilities
- `friend-invites`: the apps don't offer friend links or connections for now.

## Impact

- `apps/web`: `SettingsLayout.tsx`, `InviteDialog.tsx`, `pages/settings/connections.tsx` (deleted), the server settings page, `tests/e2e/smoke.mjs`.
- `apps/site`: docs, `sharing.yaml`, `catalog.ts`.
- `README.md`.
