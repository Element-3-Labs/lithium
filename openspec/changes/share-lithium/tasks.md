## 1. Shared

- [x] 1.1 `packages/core/src/share.ts`: networks' share links and the pitch; unit test

## 2. App

- [x] 2.1 `lib/shareLithium.ts` and `components/ShareDialog.tsx`, mounted in the default layout (not on TVs)
- [x] 2.2 Entries: profile menu, You page, About page

## 3. Website

- [x] 3.1 `components/ShareDialog.astro` (current page, `share` event), mounted in `Base.astro`
- [x] 3.2 Entries: header icon, phone menu, footer
- [x] 3.3 Header: Download primary, Donate icon, version without -beta, tooltips on icon buttons, scrollable phone menu

## 4. Checks

- [x] 4.1 e2e `apps/web/tests/e2e/share.mjs`; rerun about, sponsor, feedback, hubs-profiles
- [x] 4.2 e2e `apps/site/tests/e2e/share.mjs`; rerun changelog, feedback
- [x] 4.3 `pnpm typecheck && pnpm test`
