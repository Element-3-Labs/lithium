# Design

## Context
Per-person state is already per account on each server (`user_item_state`, `plays`, `user_ratings`, playlists, equalizer). PINs, kids profiles, library access and profile switching exist per server (`api/profiles.rs`, `auth::SWITCHABLE`). Apps keep a server list with one token per server (`apps/web/src/lib/servers.ts`). The user rejected a home server every device depends on: the household belongs to the installs, and one server is its "master" for safekeeping.

## Goals / Non-Goals
- Goals: one owner sets up the family once; per-person state on every server; PIN entry; a reinstalled or new install restores from the master; households stay private from friends sharing a server.
- Non-goals (this change): friends' servers shared with a household (phase 3, needs remote access from apps); Apple TV and the other shells (they follow the web app later, desktop first).

## Decisions
- **Each server stays the authority.** A person on a server is the account with `(household_id, person_uid)`: adopted (an existing local account, history kept) or created (`kind='local'` without a password, so the existing session, role, library and age code apply unchanged). Roles, library access, age limits and PIN hashes are enforced by that server.
- **Two token scopes, in `household_tokens`** (hash only): `manage` (people, access, install tokens) and `install` (list people, open a person's session with PIN or password). A shared device holds only install tokens, so someone with dev tools on it can't raise access or become the owner: the owner's and admins' sessions need their password, checked by the server.
- **The master copy is opaque to the server.** The install encrypts the config (AES-GCM, WebCrypto). The vault of manage tokens inside it is encrypted with a key wrapped by each owner/admin password (PBKDF2-SHA256, 600k). The rest of the config (people, servers) is encrypted with a household key every install keeps. Optimistic concurrency: `version` + `If-Match`, `409` on conflict.
- **Privacy:** every household endpoint filters by the token's `household_id`; config reads also accept an owner/admin session only when that account is a person of the household. Health exposes the household id only (to offer setup), never its name.
- **Profiles across households:** `GET /profiles` and `/auth/switch` restrict to the caller's household (or to accounts in none).
- **No household, no change:** installs without one keep signing in per server.

## Risks / Trade-offs
- A person's PIN is checked per server, so the throttle is per server: an attacker gets N × 10 tries per 15 minutes across N servers. Acceptable for a family PIN.
- If the master is lost with no other copy, the household is recreated by hand; accounts on servers (and history) remain and can be adopted again.
- shortcut: the household key and install tokens sit in the install's local storage (localStorage in the web app), like server tokens today; a keychain would need per-platform code.
