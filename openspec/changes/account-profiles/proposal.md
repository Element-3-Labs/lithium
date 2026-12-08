# Proposal

## Why
Households (`households` and `home-server`, never finished) put a family on a "master" server, sealed with the creator's password. Only owners and admins could make one. Admins couldn't unlock it, though the UI said they could, and a password change broke it. PINs sat in plain text in the vault. Admin edits drifted from the household's copy, and there were two profile switchers. People want something simpler: **every account has profiles**. Only the account holder signs in to servers, and each family member is a profile of that account, with their own play state, settings, libraries and age limit.

## What Changes
- **Profiles** (FR-18, replacing FR-15's profile switching): a profile is a `users` row tied to its holder (`users.profile_of`). It has no password and can't sign in, link a device, make API tokens or manage profiles.
- **Managing profiles:** the holder adds, edits and removes profiles (`PUT`/`DELETE /api/v1/me/profiles/{uid}`; removing asks for their account password): name, age limit, libraries, requests, and an optional PIN. A profile never gets more than its holder: its libraries and age limit are capped by the holder's, now and whenever an admin changes the holder.
- **One way in:** `POST /api/v1/me/profiles/{uid}/session` opens a profile's session (or the holder's) from the holder's session or a sibling profile's, checks the PIN, and replaces the device session. `GET /api/v1/me/profiles` lists the family. One "Who's watching?" screen does this on every server at once.
- **Every profile has an optional PIN**, the holder's included (`PUT /me/pin`). PINs are stored only as hashes.
- **Several servers:** profiles travel between the holder's servers through user-data-sync (`profile:<uid>` entries: name, age limit, requests, PIN hash), and the holder's PIN as `setting:pin`. Libraries are chosen per server. A profile arriving on a server that already has a profile of the same name becomes that profile, keeping its history.
- **Admins** see each profile under its holder in Server → Users ("Profile of …"). They can't edit or delete a profile alone; deleting a holder deletes their profiles.
- **Removed:** households, household tokens, the master server and its sealed config, `GET /profiles`, `POST /auth/switch`, `/household/*`, `household.changed`, the health `household` field, `lib/household.ts`, the household settings page and setup step, and joining a home household. A migration turns each household into a holder with profiles.

## Capabilities

### New Capabilities
- `account-profiles`: profiles of an account: managing them, opening their sessions, caps, sync between servers, what admins see, the migration from households.

### Modified Capabilities
- `user-profiles`: the profile PIN is now for profiles of a holder and syncs; switching between unrelated accounts is removed.

## Impact
- Server: migration 0074, `api/profiles.rs` (rewritten), `api/household.rs` (removed), `auth.rs` (`User.profile_of`), `api/session.rs`, `api/links.rs`, `api/tokens.rs`, `api/users.rs`, `api/avatars.rs`, `api/health.rs`, `sync.rs`.
- Web: `lib/profiles.ts` (new), `pages/profiles.tsx`, `pages/settings/profiles.tsx` (replacing household), Server → Users, connect, setup, nav, command palette, user sync. Apple TV: the profile switcher.
- Docs: PRD FR-18, the site's Profiles doc.

## Non-goals
- Profiles of remote (friend) accounts: only local accounts have profiles for now.
- Syncing a profile's libraries between servers: library ids differ per server, so the holder picks them on each one.
- Keeping the holder's session in the background while a profile is in: switching back goes through the profile's session and the holder's PIN.
