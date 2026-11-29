# Design: add-rich-metadata

## Storage

- `items` gains:
  - `tagline`;
  - `runtime` (minutes);
  - `studios` (JSON list);
  - `scores` (JSON list of `{source, value, max, votes}`);
  - `refresh_mode` (`missing`, `replace` or null).
- `rating_status` is renamed `details_status`. Ratings, credits and scores are fetched together in one "details" step per movie or show. The migration sets it back to `pending` everywhere, so existing libraries get details in the background.
- `people(id, name, sort_name, photo_source, photo, tmdb_id, tvmaze_id, tvdb_id, imdb_id, updated_at)`:
  - A unique index on each provider id.
  - Upsert finds an existing person by any provider id, else inserts. Later providers add their ids to the same row.
  - Name matching is used only to merge two providers' credits within one item.
- `item_credits(item_id, person_id, role, character, position)`:
  - Replaced as a whole per item in one transaction.
  - People left without credits are deleted at the end of each metadata run, with their photo folder.

## Photos on demand

Storing about 30 headshots per title up front would download tens of thousands of images for a large library. `people.photo_source` keeps the provider URL. `GET /people/{id}/photo` downloads it the first time and caches it in `images/people/{id}/`, reusing `images::download` and `images::variant` (they take a base directory and an id). TMDB photos are requested at `w342` rather than `original`.

## Fetching

- **Matching:**
  - Pending movies, shows, artists and albums that already have a `provider_id` are fetched by that id, never searched by title.
  - Only items without one are searched.
  - A refresh therefore never changes a match. Fixing a match stays a separate action.
- **The details pass** (replaces the ratings pass) runs for matched movies and shows with `details_status = 'pending'`:
  - **Movie:** TMDB `/movie/{id}?append_to_response=credits,release_dates`, then OMDb by IMDb id.
  - **Show:** TVmaze `/shows/{id}?embed=cast`; TMDB `/find` then `/tv/{id}?append_to_response=aggregate_credits,content_ratings` (with a key); TVDB `/series/{id}/extended` (with a key); OMDb.
  - **Merging:**
    - Credits come from the first source that has any (TMDB, then TVmaze, then TVDB). Other sources only add ids and photos to people with the same name.
    - Scores are the union by source.
    - The rating is the first source with a known age.
    - Studios come from TMDB, else the TVmaze network.
  - A manual rating is never replaced.
- **TVDB:** logs in with `{apikey, pin}` and caches the token for 25 days. A 401 drops the token and retries once.
- **OMDb:** limited to 1 request per second. A 401 (bad key, or the daily limit of the free tier) pauses OMDb for 24 hours.

## Refresh

`metadata::queue_refresh(scope, mode)` marks items and returns how many were queued. The scope is an item with its descendants, a library, or everything.
- **`replace`:** metadata and details become pending, and `refresh_mode = 'replace'`. Images are downloaded again by the normal apply step.
- **`missing`:**
  - Metadata becomes pending only for unmatched or failed items, and for matched items without a poster.
  - Details become pending only for movies and shows missing scores, credits or a rating.
  - Items with nothing to do are not marked.
- `refresh_mode` is cleared as items finish, and for everything at the end of a run (so items the run could not process, such as movies without a TMDB key, don't stay "refreshing").
- After every batch, a `metadata.progress {library_id, remaining}` event reports how many items in that library are still marked. Library stats carry the same `metadata_refreshing` count.
