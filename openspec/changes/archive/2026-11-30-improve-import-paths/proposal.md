## Why

Two gaps in Settings → Downloads:
- The downloads folder is a free-text path. Every other folder in the UI (library folders) is chosen with the server folder browser.
- The rename templates only name the file. Owners who organise shows as `{show}/Season {season}/…` can't express that, because `/` is refused.

## What Changes

- **Folder browser for the downloads folder.** "Browse…" opens the existing server folder picker. The text field stays for pasting a path.
- **Folders in rename templates.** A template may contain `/`:
  - each part before the last is a folder, and the last part is the file name;
  - the path is relative to the library folder that already holds the movie or show, else the library's first folder;
  - each part is filled and cleaned on its own, and a folder part that ends up empty (for example `({year})` with no year) is dropped.

  Without `/`, behaviour is unchanged: the file goes into Lithium's usual folder (`Title (Year)/` or `Show/Season NN/`).
- **Template validation:** no leading `/`, no `\`, no `.` or `..` parts, no empty parts, at most 5 parts, at most 200 characters.
- **Live preview.** `POST /api/v1/settings/downloads/preview` fills both templates with a sample movie and episode. The settings page shows the resulting paths as the owner types.
- **Episode numbers in season folders.** The scanner reads `Show/Season 01/02 - Title.mkv`: inside a season folder, a leading number is the episode. Without this, a template like `{show}/season {season}/{episode} - {episode_title}` would import files the scan can't recognise. When a template's folder differs from an existing folder only in case, the existing folder is reused.
- **Saving is all-or-nothing.** The settings PUT validates every field before saving any of them. Today, a bad folder still saves the templates.

Non-goals:
- renaming or moving files already in the library;
- per-library templates.

## Capabilities

### New Capabilities

### Modified Capabilities
- `media-import`: templates may contain folders.
- `library-scanning`: episode numbers inside season folders.
- `downloads`: the downloads folder is chosen with the folder browser; settings are validated before saving.

## Impact

- **Server:**
  - `acquire/import.rs`: rendering templates with folders, and choosing the destination;
  - `api/downloads.rs`: validation and the preview route.
- **UI:**
  - `pages/settings/downloads.vue`;
  - `FolderPicker.vue`: an optional starting folder.
- **API client:** regenerated.
