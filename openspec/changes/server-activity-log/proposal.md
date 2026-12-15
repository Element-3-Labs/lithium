## Why
An admin couldn't see who signed in, who failed to, or who changed a setting or deleted something. Jellyfin has an activity log; Lithium only had the Jobs page and the plays on the Overview.

## What Changes
- A new table, `activity_log`, keeps sign-ins (with the device), failed sign-ins (with the name tried), and the changes people make through the API: settings, indexers, release rules, shares, channels, AI models, users, invites, server links, libraries, matches, downloads, Wanted and requests. Lines are kept 90 days.
- API calls are recorded in one place, the auth middleware, from a table of routes (`audit::ACTIONS`) with their kind and words. What a call acts on (a user, a library, a title) is named before it runs, so a deletion still names what it deleted. Only successful calls are kept.
- Plays aren't stored twice: the log reads them from `plays`.
- `GET /api/v1/server/activity-log?kind=&user_id=&before=` (admins): the last 90 days, newest first, 100 lines at a time.
- Server → Settings → People → **Activity log**: the lines grouped by day, filtered by kind and by person, with "Show older". A title played links to its page.

## Impact
- Server: `migrations/0091_activity_log.sql`, `src/audit.rs`, `src/auth.rs` (`require_auth`), `src/api/session.rs` (sign-ins), `src/api/activity_log.rs`. Tests in `audit.rs` and `tests/it/activity_log.rs`.
- Web: `src/pages/server/[key]/activity-log.tsx`, the People group in `ServerLayout.tsx`.
- Apps: server settings are in the desktop apps and the browser only; the Apple TV has none.
- e2e: `apps/web/tests/e2e/activity-log.mjs`.
- Website: the catalog's Server section and the server feature page.
