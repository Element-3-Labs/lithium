# Tasks

## 1. The Radio page

- [ ] 1.1 Add the `radio` icon and `LiveStation.astro` diagram (made-up stations, Live badge), registered in the `diagram` enum. Verify: `pnpm --filter site build`.
- [ ] 1.2 Add `src/content/media/radio.yaml` (title, seoTitle, description, lead, order 4, builtOn, the five sections from the proposal, facts as in `docs/radio.md`) and Radio in `media` of `src/data/site.ts`. Verify: `/radio/` reads correctly at 1440 and 390 px on the dev server; the Media menu and footer list it.
- [ ] 1.3 Home grid: two columns on tablets, four on wide screens, the Radio tile showing the diagram. Verify: screenshots of the home page at 1440, 900 and 390 px.
- [ ] 1.4 e2e: `tests/e2e/media-menu.mjs` checks the menu lists Radio and opens `/radio/`; `tests/e2e/pages.mjs` covers `/radio/` (no errors, no sideways scroll). Verify: both pass against `wrangler pages dev dist`.
- [ ] 1.5 Before committing: `pnpm typecheck && pnpm test`.
