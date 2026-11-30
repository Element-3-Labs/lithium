## Context

`import::run` picks a folder with `destination()`, then names the file with `render()` when the library renames. `destination()` reuses the folder the item already has: the season folder of an episode already there, or the movie or show's top folder.

## Decisions

### A template with `/` decides the whole path below the library folder
- With folders in the template, the path is `<root>/<rendered parts…>/<rendered file>`.
  - `root` is the library folder that holds the item's existing files, else the first folder.
  - The existing-season-folder reuse is skipped, because the owner asked for a layout.
- Without `/`, `destination()` keeps its current behaviour, so existing setups don't change.
- **Alternative considered:** apply the template only below the show's existing folder. Rejected: the template's first part is usually `{show}`, which would be nested twice.
- `{season}` and `{episode}` stay two-digit, so `season {season}` gives `season 01`.

### Each part is rendered and cleaned separately
- `render()` handles one part.
- `sanitize()` already removes separators, so a title holding `/` (as in "AC/DC") can't add a folder.
- Folder parts that render empty are dropped, and an empty file part becomes "Untitled".
- Validation rejects `.`/`..` parts in the template itself. A variable can't produce them either, because `sanitize` trims dots.

### Preview on the server
- `POST /settings/downloads/preview {movie_template?, episode_template?}` → `{movie, episode}`.
- The samples are fixed: "Dune" (2021, Bluray 1080p) and "Breaking Bad" S01E02 "Cat's in the Bag" (HDTV 720p).
- It reuses `render`, so the preview can't drift from the real naming.
- An invalid template gives `400` with the reason, shown under the field.
- The UI calls it 300 ms after the owner stops typing.

### Validate everything, then save
`update_settings` first validates the templates, folder, port and interface, then writes. A folder that doesn't exist is still created, as today, but only after the other fields pass.

## Risks / Trade-offs

- A template like `{title}` with no folder for movies puts every movie loose in the library root. The owner chose this, and the preview shows it.
