# Design

## Data
- `users.profile_of INTEGER REFERENCES users (id) ON DELETE CASCADE`: the holder. A profile is a local `user` row with an unusable password hash and a username `profile-<uid>`. Its `uid` is the same on every server, so its sync entries and sessions line up.
- Its libraries are its `library_access` rows; its `max_age`, `requests` and `downloads` are capped by the holder's (`profiles::cap`), after every write to a profile and every admin change to a holder.

## API
- `GET /me/profiles`: the family of the caller (holder first): holder or profile sessions.
- `PUT /me/profiles/{uid}`: creates or updates (upsert, so the app writes the same uid to every server). Needs the holder's password; libraries outside the holder's are `400`.
- `DELETE /me/profiles/{uid}`: password; deletes the profile and its data here, and stamps the entry deleted.
- `POST /me/profiles/{uid}/session`: from a device session of the family; the target's PIN when it has one; throttled like sign-in; replaces the caller's session.
- `PUT`/`DELETE /me/pin` stay, for the holder's own PIN; profiles get `403`.

## Sync
- `profile:<uid>` entries belong to the holder: `{name, max_age, requests, pin_hash}`. Applying one creates or updates the profile (no libraries until the holder picks them here), or deletes it. Only holders' sessions may apply them.
- A new uid with the same name (case and accents folded) as a profile already here takes it over, keeping its history: the old uid's entry is stamped deleted, so the change settles on every server.
- `setting:pin` carries the holder's PIN hash. Profiles can't apply it.

## Client
- `lib/profiles.ts`: the family (merged across servers by uid), `enter(uid, pin)` on every signed-in server (a server where it fails stays as it was only if it isn't the profile's; one where the profile is missing is signed out), saving and removing on every server.
- Per-person device keys (queue, last page) are kept per uid as before. A profile's device settings are synced under its uid; the holder's keep the device's own bucket.

## Migration
For each household, the holder is its owner or admin who linked it first; its `user` members become that holder's profiles and take the household person's uid (unless taken), so the same person matches on every server. Each holder gets `profile:` entries stamped 0. Then the household tables and columns go.
