# Design: add-parental-controls

## Ratings

- `items` gains:
  - `content_rating` (as shown, e.g. `PG-13`);
  - `min_age` (the integer used for filtering);
  - `rating_source` (`provider` or `manual`);
  - `rating_status` (`pending`, `done`).
- Mapping lives in `metadata/ratings.rs`. Systems covered:
  - US film: G 0, PG 8, PG-13 13, R 17, NC-17 18.
  - US TV: TV-Y and TV-G 0, TV-Y7 7, TV-PG 8, TV-14 14, TV-MA 17.
  - UK: U 0, PG 8, 12 or 12A 12, 15, 18.
  - Bare numbers and `FSK n`, `ab n`: n.
  - Unknown strings are unrated.
- **Region:** the region of the metadata language (`fr-FR` → FR), then US, then the first region whose rating maps.
- **Movies:** the TMDB movie request appends `release_dates`.
- **Shows:** TVmaze has no ratings. With a TMDB key, `/find/{tvdb_id}` (or the IMDb id) gives the TMDB TV id, and `/tv/{id}/content_ratings` gives ratings.
- **Background pass:** a ratings pass in the metadata agent handles matched movies and shows with `rating_status = 'pending'`, so existing libraries get ratings without a full refresh. Re-matching an item resets it to pending.

## Enforcement

- `users.max_age` is null (no limit) or an age. Owners and admins can't have one; a CHECK on role enforces it.
- `CurrentUser.user.max_age` feeds one SQL fragment, `library::age_filter(alias)`, which is true when either:
  - no limit applies, or the item's library kind is music or other;
  - `coalesce(item.min_age, parent.min_age, grandparent.min_age)` is ≤ the limit. Seasons and episodes inherit from their show.
- Unrated movies and shows (null `min_age`) fail the check.
- The fragment is added to every item query that serves a user:
  - item get, children and images (through `visible_item`);
  - library item lists and search;
  - continue watching;
  - file lookup for streaming, media info and playback start (through `visible_file`).
- A hidden item answers `404`, like an inaccessible one.

## Switching

Kids profiles (`max_age` set) join the profile switcher list. A PIN is optional for them: anyone on the shared TV may become the kid. Leaving a kids profile for an adult still needs that adult's PIN.
