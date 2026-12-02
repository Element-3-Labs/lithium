# Proposal

## Why

Naming templates mixed token styles: `{title}` and `{show}` were the same value under two names, and `{episode_title}` added a suffix. Music had no template: albums kept their downloaded file names. Admins want one consistent vocabulary, and music named like the rest (FR-6, FR-16).

## What Changes

- **Tokens are dotted, named by owner:**
  - `movie.*`, `show.*`, `season.number`, `episode.*`;
  - `artist.name`, `album.*`, `disc.number`, `track.*`;
  - `release.*`, `ids.*`.

  Each template accepts its own kind's tokens plus `release.*` and `ids.*`. The old names still read, as aliases, and a migration rewrites saved templates to the new names.
- **A Tracks template** (`import_track_template`; default `{artist.name}/{album.title} ({album.year})/{track.number} {track.title}`) names album tracks when renaming is on.
  - Each track's number, disc and title come from its tags, then its file name, then its position.
  - Covers keep their names.
- **Settings → Downloads** shows a Tracks field with its preview. The token buttons use the new names.

## Non-goals

- Reorganizing music already in a library (Organize stays for movies and shows).
- Replacing albums with upgrades.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `media-import`: tokens, the Tracks template, renamed album imports.

## Impact

`acquire/naming.rs`, `acquire/import.rs`, `acquire/torrents.rs`, `api/downloads.rs`, `api/libraries.rs`, migration `0049_naming_tokens.sql`, `components/TemplateField.tsx`, `pages/server/[key]/settings/downloads.tsx`, the API client.
