## Why
Sites whose definition reads XML answers (Torznab-style feeds such as C411) showed "Can't be added: xml responses". Many definitions also use lookaround in their regular expressions, and almost all write dates in .NET layouts, which gave no date.

## What Changes
- XML answers are read as written (not as HTML, which empties `<link>` and drops CDATA) and the definition's CSS selectors run on them.
- Regular expressions in definitions run on fancy-regex: lookaround and backreferences work.
- `dateparse` takes .NET layouts (`ddd, dd MMM yyyy HH:mm:ss zzz`) as well as Go ones, and offsets with or without a colon.
- On start, stored definitions are judged again, so a site the engine can now run is offered without waiting for its file to change.

## Impact
- `acquire/cardigann`: `select.rs` (XML tree), `site.rs`, `definition.rs`, `filters.rs`, `template.rs`, `source.rs` (re-check on start).
- New dependency: fancy-regex.
- On the current catalog: 494 of 587 definitions run (XML and lookaround refusals are gone).
