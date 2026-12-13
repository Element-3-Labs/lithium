## Context
Items have one `title`, `overview` and `tagline`, in the server's metadata language (`metadata_language`, default `en-US`). Every route reads items through `item_columns()` in `api/items.rs`, with the signed-in person bound as `?1`. `users.content_language` (e.g. `fr-FR`, or null for "same as this device") today only drives Discover's TMDB calls in the clients.

## Decisions
- **Stored per item and language**: `item_translations(item_id, language, title, overview, tagline, fetched_at)`, primary key `(item_id, language)`, rows go with their item. A fetch that found nothing still writes a row (empty fields), so it isn't asked again; a title refreshed since (`metadata_updated_at` after `fetched_at`) is fetched again.
- **Served in the one place**: `item_columns()` takes each of title, overview, tagline (and an episode's `show_title`) from the person's language row when it has one, else the item's own: `coalesce((SELECT … FROM item_translations t WHERE t.item_id = i.id AND t.language = (SELECT content_language FROM users WHERE id = ?1)), i.…)`. A person with no language set, or the server's language, gets the item as it is. Sorting and search keep the server's title.
- **Fetched from TMDB** with `language=<locale>`: a movie `GET /movie/{tmdb}`; a show `GET /find/{imdb or tvdb}` once for its TMDB id, then `GET /tv/{id}` and `GET /tv/{id}/season/{n}` (the season's name, summary and every episode's, matched by number). TMDB returns empty fields where it has no translation: those stay the server's.
- **When**: a background job, one at a time, for the languages in `users.content_language` other than the server's: started at launch, when a person changes their language (`PATCH /me`), and after matching or a refresh. Without a TMDB key it does nothing.
- `shortcut:` a client whose person left "same as this device" gets the server's language (the server doesn't know the device's); the client could send its locale later.

## Risks / Trade-offs
- A large library in a new language means one request per movie, show and season: spread over time by the job (TMDB allows about 40 per second; the job keeps well under).
- Music and titles TMDB doesn't know keep the server's text.
