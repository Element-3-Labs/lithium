## Why
AGENTS.md asks for an e2e script for every feature, but nothing checked it: 45 of the 163 features on the website had none, the whole way from a release to a played file among them.

## What Changes
- `apps/web/tests/e2e/coverage.ts` maps every feature of the website's catalog to its scripts, or says why no browser can walk it and what tests it instead. A unit test fails on a feature without one.
- The missing scripts, against stand-ins of outside services. A bug they find is fixed here.
- A show can monitor only the episodes checked (`some`): checking one episode of a show set to none used to search for nothing.
- An upgrade never deletes a file the owner already had where a download goes.
- Each release's server archive is started on its own before it's published (`scripts/check-server-archive.sh`).

## Impact
- `apps/web/tests/e2e/`; settings for test servers only: `LITHIUM_TMDB_URL`, `LITHIUM_MUSICBRAINZ_URL`, `LITHIUM_COVER_ART_URL`, `LITHIUM_OMDB_URL`, `LITHIUM_OPENSUBTITLES_URL`, `LITHIUM_TORRENT_LOCAL`, `LITHIUM_MONITOR_MINUTE_SECONDS`.
