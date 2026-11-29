# Tasks

## 1. Foundations

- [x] 1.1 Server: add library `stats` (counts, total size, metadata pending, sample artwork) with tests; verify `cargo test` passes
- [x] 1.4 Server: artwork palette extraction on poster download (`colors` on items, migration 0006) with unit tests on synthetic images (blue/orange poster, near-white poster contrast); verify `cargo test` passes
- [ ] 1.2 Scaffold `apps/server-ui` (Nuxt 4 SPA, Tailwind v4, shadcn-vue base components, theme tokens, dev proxy for /api incl. WebSocket) and `packages/api-client` (generated schema + client) with a regenerate script; verify `pnpm --filter server-ui build` and typecheck pass
- [ ] 1.3 Write the impeccable surface brief for `apps/server-ui` with the direction contract; verify all six blocks are present

## 2. Session and setup

- [ ] 2.1 `useApi` (401 redirect, problem details), `useSession`, route middleware, sign-in page and sign-out; verify Vitest tests for error mapping and guard decisions
- [ ] 2.2 Setup wizard (owner, first library with folder browser, TMDB key, done); verify end-to-end against a blank server in the browser

## 3. Shell and libraries

- [ ] 3.1 Navigation shell (sidebar / phone menu), setup checklist banner, Advanced toggle, TV mode and spatial navigation; verify Vitest tests for checklist logic and spatial navigation
- [ ] 3.2 Libraries page (cards with artwork, stats, live status via events), add/edit/delete/rescan dialogs with folder browser, access management; verify in the browser with a scanning library

## 4. Browse, play, users, settings

- [ ] 4.0 `useArtworkTheme` and its use on item pages and focused tiles (smooth, reduced-motion aware, contrast-safe); verify by opening two items with different posters
- [ ] 4.1 Library browse grid with search, item page with children, player with resume/progress and unsupported-format message, watched toggle; verify playback and resume in the browser
- [ ] 4.2 Users admin pages, settings (account, devices, metadata); verify create user → grant library → sign in as that user

## 5. Integration, review and docs

- [ ] 5.1 CI job for the web UI (install, typecheck, test, generate) and README for running dev and serving the build; verify CI green
- [ ] 5.2 Impeccable finish: captures at desktop/phone/TV, detector, finish reviewer, fixes, DESIGN.md via documenter; verify a ship verdict and DESIGN.md + `.impeccable/design.json` exist
