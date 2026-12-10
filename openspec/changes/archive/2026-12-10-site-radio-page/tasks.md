# Tasks

## 1. The Radio page

- [x] 1.1 Add the `radio` icon. The drawn `LiveStation` diagram was dropped: radios had shipped by then, so a capture of a Radio library (its radios and Made for you, credited demo albums only, no station logos) took its place (`scripts/screenshots-radio.mjs`, `radio.jpg`).
- [x] 1.2 Add `src/content/media/radio.yaml` (order 4: radios, the dial, Made for you, Start radio, web stations) and Radio in `media` of `src/data/site.ts`. Verified: `/radio/` at 1440 and 375 px; the Media menu and footer list it.
- [x] 1.3 Home grid: two columns on tablets, four on wide screens, the Radio tile showing the capture. Verified at 1440 and 900 px.
- [x] 1.4 e2e: `tests/e2e/media-menu.mjs` checks the menu lists Radio; `tests/e2e/pages.mjs` covers `/radio/` (every built route). Both pass against `wrangler pages dev dist`.
- [x] 1.5 `pnpm typecheck && pnpm test`.
