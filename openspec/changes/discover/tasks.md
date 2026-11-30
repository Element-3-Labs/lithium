## 1. Client data

- [x] 1.1 `lib/discover/cache.ts`: in-memory cache of provider answers (6 hours)
- [x] 1.2 `tmdb.ts`, `tvmaze.ts`, `listenbrainz.ts`, `musicbrainz.ts`: lists, details, certifications, lookups
- [x] 1.3 `rows.ts`: rows by kind, genre, kids age and "For you" seeds; no-key fallbacks
- [x] 1.4 `servers.ts`: "here" through `GET /items/lookup`, request states, seeds from `/me/continue` and `/home`
- [x] 1.5 Vitest: parsers, row building, age-to-certification mapping

## 2. UI

- [x] 2.1 `components/RequestDialog.tsx` lifted from the Requests page; `components/Row.tsx` from Home
- [x] 2.2 `pages/discover.tsx` with kind and genre pills, rows, Show all, sidebar entry
- [x] 2.3 `components/NotHere.tsx` in the title page's not-found branch
- [x] 2.4 e2e `tests/e2e/discover.mjs` (Chrome, WebKit)
