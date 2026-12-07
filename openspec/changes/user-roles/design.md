# Design

## Context

Roles are `owner`, `admin`, `user` (`users.role`). Migration 0009 has `CREATE UNIQUE INDEX users_one_owner ON users (role) WHERE role = 'owner'`, which makes a second owner impossible. `api/users.rs` refuses `owner` in create and update (`no_owner_role`), refuses any change to the owner's role, and refuses deleting the owner. Session resolution reads the account's role on every request, so a role change already applies at once.

Owner-only checks elsewhere test the caller's role, not "the" owner: `api/household.rs` (leave a household), `api/avatars.rs` (an owner's photo), backups (now owner or admin). Notifications go to `role IN ('owner', 'admin')`. None assume a single owner, so they keep working with several.

## Goals / Non-Goals

**Goals:** several owners; owners change any local account's role; never zero owners; admins can't touch owners; the users page says why Remove is missing.

**Non-Goals:** owner invites, custom permissions, one-step ownership transfer, remote accounts with roles.

## Decisions

- **Drop the unique index** in a new migration (`DROP INDEX users_one_owner`). No data changes. Rejected: keep the index and add an "owners" table, more code for the same rule.
- **Last-owner rule in a write transaction.** Update and delete run in `db::begin_write` (`BEGIN IMMEDIATE`): count owners other than the target, refuse with `400` if none and the change takes the target's owner role away, then write. `BEGIN IMMEDIATE` serializes the two concurrent demotions in the spec scenario; the second sees one owner left and is refused.
- **Who may do what**, one function used by create, update and delete:
  | Caller | Target | Allowed |
  |---|---|---|
  | owner | anyone local | any role, delete (not self) |
  | admin | user/admin | Manage/Watch, delete (not self) |
  | admin | owner | nothing (`403`) |
  | admin | → role owner | `403` |
  An admin can't change their own role (as today in the UI; now also on the server).
- **Status codes.** `403` for "your role can't do this", `400` for "this would break a rule" (last owner, self-delete, remote role). This matches the existing ones.
- **UI.** `UserDialog` gets the role list from the caller's role: owners see Owner / Manage / Watch (also on their own account and on other owners), admins see Manage / Watch and no Edit on owners. The users row shows "You" or "The only owner" in muted text where Remove would be; the server stays the authority and its message shows if a race refuses it.

## Risks / Trade-offs

- **A demoted owner loses owner actions at once**, also mid-session on other devices. Intended.
- **Code that later assumes one owner** (e.g. "the owner's name" on a page) would pick an arbitrary one. Mitigation: none exists today (checked with a search for `role = 'owner'` queries); a spec line says owner actions are open to every owner.

## Migration Plan

The migration only drops an index, so it is safe on any existing database, and the backup before upgrades copies the database first. Rolling back to an older server with two owners would fail its index check only if that older server recreated the index, which it doesn't (indexes are created by their migration once).

## Open Questions

None.
