## Why
People who use a server can only watch what is already there. Requests let them ask for a movie, a show or an album without bothering the admin by other means. Admins decide, and an accepted request downloads by itself through Wanted.

## What Changes
- **Per-user permission** (`requests`): *Not allowed*, *Allowed* (an admin answers) or *Auto accept*. The default is *Allowed*, and admins are always auto-accepted.
- **New `requests` API:**
  - search titles (TMDB, TVmaze or MusicBrainz), each marked as in your library, coming soon or already requested;
  - create a request with an optional message;
  - list your own requests, or everyone's for admins;
  - accept, with an optional library, quality profile and episodes;
  - refuse, with an optional reason;
  - withdraw a pending request;
  - dismiss a request from "Now available".
- **Accepting** creates the Wanted entry (or joins an existing one) and searches the indexers.
- **Home** gains a "Now available" row: the caller's accepted requests that arrived in a library they can see, until dismissed.
- **Web:**
  - a Requests page for everyone allowed: search, choose, add a message, and follow "What you asked for";
  - a Requests section in the server admin, with a count of pending requests;
  - the permission in the user dialog;
  - the Home row and its toggle in Home settings.

## Capabilities
### New Capabilities
- `requests`: asking for titles, and admins' answers.

### Modified Capabilities
- `home-sections`: the "Now available" row.

## Impact
- Migration `0035_requests.sql`: `users.requests` and the `requests` table.
- Server:
  - `api/requests.rs`, `api/home.rs`, `api/users.rs`, `auth.rs`;
  - `api/wanted.rs`: `lookup` is shared, and `search_titles` is public.
- Web:
  - `pages/requests.tsx`, `pages/server/[key]/requests.tsx`;
  - `AppNav`, `ServerLayout`, `UserDialog`, Home.
