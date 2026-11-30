## Decisions

### One template module
- `acquire/naming.rs` holds `Naming`, the parser (`pieces`), `render`, `check_template`, `sanitize`, and the preview helpers.
- `library_path` gives the path a template produces inside the library, including Lithium's usual folders when the template has none.
- `recognized` runs the scanner's own parser on that path.
- Imports and the organize feature (next change) share it.

### Parsing
- Each path part is read into text, tokens and optional sections.
- Doubled characters are literals.
- Digits apply only to `season`, `episode` and `episodes` (1–4).
- A template saved before a rule existed, and no longer readable, is used as plain text, so imports never fail on it.

### The scanner check is the safety net
- The preview fills a sample movie (Dune, 2021) and episode (Breaking Bad S01E02), then runs `parse_movie`/`parse_episode` on the resulting path.
- When the scanner wouldn't recognise the result, the UI warns. It doesn't refuse: the owner may have reasons.
- The organize feature skips such moves instead.

### Numeric season folders
- `01` counts as a season folder only when it has a parent folder (the show).
- So `24/S02E01.mkv` (a show named "24") still reads as the show "24".
