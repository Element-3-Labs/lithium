# Proposal

## Why

A server has exactly one owner: the account made at setup. Its role can never change, nobody else can become owner, and it can never be removed. When the setup account isn't the person who runs the server (a test account, a partner who set it up, an account made by an installer), the real manager is stuck as an admin: they can't see owner-only pages, can't take over, and can't clean up the old account. On the users page this shows as an Edit button that fails on the owner, and Remove buttons that are missing with no reason given.

This implements FR-15 ("Local accounts (owner, admin, user)… Permissions: … can manage") more fully: who manages a server is a choice the household makes, not a fact fixed at setup.

## What Changes

- **Several owners.** Any number of accounts can be owners. The database no longer allows only one.
- **Owners change any role.** An owner can make anyone (local) an owner, a manager (admin) or a watcher (user), including other owners and themselves.
- **A server always keeps an owner.** Demoting or removing the last owner is refused, in one transaction, so two owners can't demote each other at the same moment and leave none.
- **Admins stay below owners.** Admins can still switch people between Manages and Watches, add and remove watchers and managers, but can't make an owner, change an owner, or remove one.
- **Removing an owner.** Another owner can remove an owner account, unless it is the last one. Nobody removes their own account (unchanged).
- **Remote accounts** (people from another server) stay Watches, as now.
- **Owner-only actions** (leaving a household today, anything owner-only later) work for every owner.
- **Users page.** The Edit dialog shows the role choice as Owner / Manage / Watch to owners, Manage / Watch to admins; admins don't get Edit on owners. Where Remove is missing, the row says why ("You", "The only owner"), visible without hover.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `user-management`: Roles (several owners, at least one), Create accounts (an owner may create an owner), Update accounts (owners change any role; the last owner keeps the role; admins can't touch owners), Delete accounts (an owner may remove another owner unless it's the last one).

## Non-goals

- Invite links carrying the owner role: an owner promotes someone after they join.
- Finer permissions (per-feature rights, custom roles).
- Transferring ownership in one step ("make X owner and step down"): it is two edits.
- Changing roles of remote accounts.

## Impact

- **Database:** a migration drops the `users_one_owner` unique index.
- **Server:** `api/users.rs` (create, update, delete rules, last-owner check in a write transaction), `api/invites.rs` unchanged (still refuses owner), `api/household.rs` and `api/avatars.rs` already check the role, not a single owner.
- **Web:** `components/UserDialog.tsx` (the Owner choice; editable role for owners, including their own), `pages/server/[key]/users.tsx` (no Edit on owners for admins; why Remove is missing).
- **API client:** regenerated (descriptions only; the `role` field already allows `owner`).
- **Tests:** integration tests in `tests/it/` for roles, a vitest for the dialog's role choices.
