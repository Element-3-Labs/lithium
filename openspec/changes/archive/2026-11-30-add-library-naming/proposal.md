## Why

Naming templates are server-wide, and their language is small: `{title}`, `{year}`, `{season}`, `{episode}`, `{episode_title}`, `{quality}`. Owners who keep, say, a Kids library or an Anime library organised differently can't name each one its own way. They also can't use Plex/Jellyfin id hints, editions, or optional parts.

The owner's own layout, `{show}/{season}/E{episode} {episode_title}`, makes season folders named `01`, which the scanner doesn't read.

## What Changes

- **Per-library templates:** `libraries.movie_template` and `libraries.episode_template`, where null means the server's (Settings → Downloads).
- **Richer template language:**
  - **New tokens:** `{resolution}`, `{source}`, `{edition}` (Extended, Director's Cut, IMAX…), `{episodes}` (`02-03` for a multi-episode file), and the ids `{tmdb}`, `{imdb}`, `{tvdb}`, `{tvmaze}`.
  - **Digits:** `{season:1}` or `{episode:3}`.
  - **Optional sections:** `[ … ]` is kept only when its tokens have values.
  - **Literals:** `{{`, `}}`, `[[` and `]]` (for Plex hints like `{{tmdb-{tmdb}}}`).
  - **Validation:** unknown tokens and unbalanced brackets are refused.
- **Editions** are parsed from release names.
- **Numeric season folders:** in a shows library, a folder of 1–2 digits inside a show folder is a season folder (`Show/01/E02 Title.mkv`).
- **Recognition check:** the template preview says when Lithium wouldn't recognise files laid out that way.
- **UI:** a shared template field with token chips, a live preview and the warning. It's used in Settings → Downloads and in each library's rename settings.

## Capabilities

### New Capabilities

### Modified Capabilities
- `media-import`: per-library templates, the token language, and the recognition preview.
- `library-scanning`: numeric season folders.

## Impact

- Migration `0027_library_naming.sql`.
- New `acquire/naming.rs`: templates moved out of `import.rs`.
- `acquire/release.rs` (edition), `library/parse.rs`, `api/libraries.rs`, `api/downloads.rs` (preview).
- **UI:** `components/TemplateField.vue`, `LibraryFields.vue` or `LibraryDialog.vue`, `pages/settings/downloads.vue`.
