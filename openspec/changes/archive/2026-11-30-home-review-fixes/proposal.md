## Why
A review of `home-sections` found three behaviours that didn't do what the feature promised:
- **Badge photos:** they showed only to admins. Everyone else saw initials, because the photo endpoint refused them.
- **Rediscover:** it showed nearly the same list every day. The daily "shuffle" only rotated one fixed order.
- **Rewatching:** rewatching an early episode removed the show from "New episodes for you".

## What Changes
- **Badge photos:** anyone signed in may load the photo of someone who shares what they watch and has watched something, exactly the people who can appear in a badge. Everyone else's photo stays private as before.
- **New episodes for you:** it follows the *furthest* episode watched in each show. Shows are still ordered by most recent watch.
- **Rediscover:** a per-day hash orders the titles, so each day gives a genuinely new order, still stable within a day.
- **Internal:**
  - one library-access rule (`library::item_visible`, `library_access`) replaces five copies of the same SQL;
  - the next-episode lookup returns the season in its own query.

## Capabilities
### New Capabilities
None.

### Modified Capabilities
- `home-sections`: Home rows from every server, Activity sharing.

## Impact
- **Server:**
  - `src/api/avatars.rs` and `src/api/home.rs`;
  - `src/library/mod.rs` (shared access rule), used by `search.rs`, `playback.rs`, `people.rs` and `items.rs` (`item_select_with`).
- **No API shape change.**
