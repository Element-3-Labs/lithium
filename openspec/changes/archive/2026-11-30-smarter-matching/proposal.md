## Why
Automatic matching takes the provider's first result from the file's year. A folder named `SEVEN (2020)` (the 1995 film, named after a remaster) matched an obscure 2020 film called *Seven*. Fixing it means typing the provider's id by hand. Nothing records how sure a match was, so nobody can find the doubtful ones.

## What Changes
- **Scored matching:** candidates for movies, shows, artists and albums are scored on title, year (±1 allowed), popularity and, for movies, the file's real length against the runtime. The best one wins, and each match keeps a confidence and the reasons it's doubtful.
- **New endpoints (admins):**
  - `GET /items/{id}/metadata/candidates` searches the provider for a title;
  - `POST /items/{id}/metadata/confirm` marks a match as checked;
  - `GET /matches` lists doubtful and unmatched titles.
- **Manual matches** count as checked, with full confidence.
- **Web:**
  - "Fix match" becomes a search with posters (the id field stays under Advanced);
  - a Matches section in server administration lists doubtful titles with "Looks right", "Use …" and "Fix…";
  - title pages note a doubtful match.

## Capabilities
### New Capabilities
None.

### Modified Capabilities
- `metadata`: Automatic matching, Refresh and manual match.
- `web-ui`: Server administration (Matches section).

## Impact
- **Server:** new `src/metadata/scoring.rs`; `metadata/{mod,tmdb,tvmaze,musicbrainz}.rs`; `api/items.rs`; new `api/matches.rs`.
- **Database:** migration `0032_match_confidence.sql`; `seekable-hls` moves to `0033`.
- **Web:** `components/FixMatchDialog.tsx`, `pages/server/[key]/matches.tsx`, the title page, `ServerLayout`, and the Overview.
