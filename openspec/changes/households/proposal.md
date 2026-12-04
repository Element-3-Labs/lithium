# Proposal

## Why
Each Lithium server has its own accounts, and every app signs in to every server separately. A family sharing a TV shares one account (one watch history), or signs everyone in on every server. People want one owner who sets up the family once: profiles with a PIN, each with its own history on every server, without a central server every device depends on.

## What Changes
- A **household** belongs to the Lithium installs (apps): an owner, admins and people (kids profiles keep their age limit). Owner and admins sign in with a password; others enter with an optional 4–8 digit PIN.
- Each person has **their own account on each server** of the household (an existing account can be adopted, keeping its history), so playback state, watched marks, ratings and playlists stay per person.
- Servers give a household two kinds of tokens: **manage** tokens (create, adopt and remove its people, set their libraries, age limit and PIN) and **install** tokens (list its people, switch to one with their PIN or password).
- One server is the household's **master**: it keeps the household's config (people, servers, and a vault of manage tokens encrypted with the owner's and admins' passwords). Installs sync from it; a fresh install sets itself up from it with the owner's or an admin's password, and a master found on the home network is offered at first run.
- Households are **private**: a friend with an account, or another household, on the same server can never read your household's config or people, nor switch to them.
- The app's "Who's watching?" covers all the household's servers at once; device-side state (offline progress queue, remember, queue) is kept per person.
- Later phase: a friend's server shares libraries with a whole household through a household invite.

## Capabilities

### New Capabilities
- `households`: households on servers and installs: people accounts per server, manage and install tokens, the master copy, setting up an install from a master, privacy between households.

### Modified Capabilities
- `user-profiles`: profile switching is limited to the caller's own household.

## Impact
- Server: migration 0055 (`users.household_id`, `users.person_uid`, `households`, `household_tokens`), new `api/household.rs`, `auth.rs` (household tokens), `api/profiles.rs`, health.
- Web and desktop: `lib/household.ts` (new), `lib/servers.ts`, `lib/session.ts`, offline progress, profiles page, connect page, a Household settings page.
- No change for installs without a household: they sign in per server as today.
