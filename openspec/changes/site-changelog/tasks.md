# Tasks

## 1. The page

- [x] 1.1 Add `releases(text, upTo)` (split on `## <version> — <date>`, drop the intro and versions above `upTo`) with tests in `apps/site/tests/`: order kept, a newer section dropped, the real `CHANGELOG.md` parses with a date for every version. Verify: `pnpm --filter site exec vitest run`.
- [x] 1.2 Add `src/pages/changelog.astro` (legal pages' frame, one `h2#v<version>` with date per release, bodies rendered as markdown), the footer link, and the page in site search. Verify: `pnpm --filter site build`; the page reads correctly at http://localhost:4321/changelog/ and on a 390 px wide screen.
- [x] 1.3 `releaseNotes` points to `/changelog/#v<version>` (header pill, download page). Verify: in the built site, both links target the section.
- [x] 1.4 e2e: extend `apps/site/tests/e2e/pages.mjs` (or add `changelog.mjs`): the footer link opens the page, the first `h2` is the announced version, the header pill lands on its section, keyboard Tab reaches the links in a release. Verify: the script passes against `wrangler pages dev dist`.
- [x] 1.5 Before committing: `pnpm typecheck && pnpm test`.
