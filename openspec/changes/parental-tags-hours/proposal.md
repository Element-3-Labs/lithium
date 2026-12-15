## Why
An age limit alone can't express what many households want: hide a kind of title whatever its rating (a tag such as "horror"), allow only a hand-picked set, or keep the TV off outside set hours. Plex and Jellyfin both offer tag limits and access schedules.

## What Changes
- Per person (role `user`) and per profile: **blocked tags** (titles with any of them stay hidden, and a show's tags hide its episodes), **allowed tags** (when set, only movies and shows with one of them are shown; music and other libraries are left alone) and **viewing hours** (periods of days and times, in the server's time; outside them nothing plays).
- The server enforces them where it enforces the age limit (lists, search, details, children, images, continue watching, files) and refuses playback outside the hours with `403` and a message saying when watching is allowed: REST streams and playback sessions (cast and DLNA go through them), offline copies, and the Jellyfin and Subsonic music APIs.
- `PATCH /users/{id}` takes `blocked_tags`, `allowed_tags` and `schedule`; `PUT /me/profiles/{uid}` takes them too, and they travel with the profile to the holder's other servers.
- Web: a "Tags and viewing hours" section in the user dialog and in the profile editor. Apple TV: the same in its profile editor (times picked by the half hour with the remote). Apple TV has no user administration (as before), so the user dialog part is web-only.
- Tags come from "Edit info" (edit-metadata).

## Impact
- Migration `0096_parental_tags_hours.sql` (`users.blocked_tags`, `allowed_tags`, `schedule`).
- `src/parental.rs` (new), `auth.rs`, `api/users.rs`, `api/profiles.rs`, `library/mod.rs`, the item, file and download queries, playback entry points.
- `@lithium/core` `parental.ts`, web `ParentalLimits.tsx`, Apple TV `settings/ParentalLimits.tsx`.
- Not covered: Discover (its titles aren't in a library, so they have no tags); a holder's own limits aren't passed down to their profiles (marked as a shortcut).
