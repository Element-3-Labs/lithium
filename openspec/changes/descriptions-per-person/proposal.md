## Why
A person who sets "Language of descriptions" to French still reads library titles and summaries in English: that setting only reaches Discover, and the library's descriptions come from the server in its one metadata language. A household can speak several languages, so the language has to be each person's.

## What Changes
- The server keeps, per title, the translations of its title, summary and tagline in the languages people chose ("Language of descriptions"), fetched from TMDB: movies by their TMDB id, shows through their IMDb or TVDB id, seasons and episodes with their show (one request per season).
- Every item the server returns to a person carries their language's title, summary and tagline when there is one, else the server's.
- Translations are fetched in the background: when a person picks a language, when titles are matched or refreshed, and at start. Only the languages someone chose are fetched.
- The setting's hint says it covers the libraries and Discover.

## Capabilities
### Modified Capabilities
- `metadata`: per-person description language.

## Impact
- Server: a migration (`item_translations`), `metadata/translations.rs` (fetching), `api/items.rs` (the item columns), `api/me.rs` (a language change starts a fetch), the matcher (after a match or refresh).
- Web and Apple TV: nothing to change beyond the setting's hint (they show what the server returns).
- Needs the server's TMDB key; without one, descriptions stay in the server's language. Titles with no TMDB counterpart (music, files TMDB doesn't know) stay as they are.
