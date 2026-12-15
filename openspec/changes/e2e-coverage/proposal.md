## Why
AGENTS.md asks for an e2e script for every feature, but nothing checked it: 45 of the 163 features on the website had none, the whole way from a release to a played file among them.

## What Changes
- `apps/web/tests/e2e/coverage.ts` maps every feature of the website's catalog to its scripts, or says why no browser can walk it and what tests it instead. A unit test fails on a feature without one.
- The missing scripts, against stand-ins of outside services. A bug they find is fixed here.

## Impact
- `apps/web/tests/e2e/`; `LITHIUM_OMDB_URL` and `LITHIUM_OPENSUBTITLES_URL` (test servers only) in the server.
