# Tasks

## 1. Scaffold

- [x] 1.1 Create `apps/site` (Astro static, `@tailwindcss/vite`, `@astrojs/check`, vitest) with `dev`, `build`, `typecheck`, `test` scripts; verify `pnpm --filter site build` and root `pnpm typecheck` pass
- [x] 1.2 Add `src/styles/site.css` with the web UI's tokens, and `src/layouts/Base.astro` (header nav, footer with legal links and "Cookie settings", skip link, focus ring, reduced motion); verify a placeholder `/` builds and tabs through with visible focus

## 2. Content pages

- [x] 2.1 Landing page `/` (hero, free & open source, "one app instead of six", feature grid, platforms, download and donate CTAs) with placeholder images; verify every feature tile links to an existing route in the build output
- [x] 2.2 Feature pages `/features/{library,streaming,automation,sharing,apps}` from a Markdown content collection; verify build and that no page names a tracker, indexer or debrid service (grep check in a vitest test over `src/content`)
- [x] 2.3 `/compare` capability table and `/download` with `src/data/downloads.ts` placeholders shown as "Coming soon"; verify no download button has a working `href` while its link is empty
- [x] 2.4 Legal pages `/privacy`, `/terms`, `/cookies`, `/legal`, `/credits` and a `404`; verify footer links resolve in the build output

## 3. Cookie banner

- [x] 3.1 Banner in the base layout (Accept/Decline, link to `/cookies`, stored choice, footer reopen, `data-consent` script gating); verify with a Playwright script in `apps/site/tests/e2e/` that decline persists across reload and reopen moves focus to the banner

## 4. Donations

- [x] 4.1 `functions/lib/` validation, Stripe signature verification and board ranking with vitest tests (amount bounds, currency allowlist, control chars, valid/tampered/stale signatures, grouping, ordering, hidden, anonymous count); verify `pnpm --filter site test` passes
- [ ] 4.2 D1 migration, `wrangler.toml`, `functions/api/checkout.ts`, `stripe-webhook.ts`, `board.ts`; verify with `wrangler pages dev` + Stripe test mode + `stripe listen`: a public and an anonymous donation, a replayed webhook counted once
- [x] 4.3 `/donate` form and board UI, `/donate/thanks`; verify keyboard-only submission, inline `400` errors, and the "board could not load" state with the function stopped
- [x] 4.4 `apps/site/README.md`: Cloudflare/Stripe setup, secrets, migrations, hiding a donation; verify the documented commands run against local D1

## 5. Screenshots

- [x] 5.1 `scripts/demo-media.sh` seeding open-licensed movies, public-domain series episodes and CC music into a given data folder; verify a release server on its own port matches the titles with posters
- [x] 5.2 `scripts/screenshots.mjs` capturing Home, library, title, player, music, calendar, downloads, households and TV mode into `src/assets/screenshots/`; review every capture for non-free artwork, then replace placeholders on all pages and fill `/credits`; verify build and stop the demo server

## 6. Pages by media type

- [x] 6.1 Media collection, `/movies/`, `/shows/`, `/music/` template and shared section rows; verify build and the link test
- [x] 6.2 Diagrams (quality ladder, playback decision, watch while downloading, up next, episode monitoring, calendar week, genre EQ, crossfade) with text alternatives; verify at 1440 and 375 without overflow
- [x] 6.3 Media menu in the header, mobile menu and footer links, landing tiles; verify Tab, Enter and Escape on the menu with a Playwright script
- [x] 6.4 New captures (equalizer, queue, smart playlist, quality settings, fix match, people, subtitles, scrubber; TV episodes if a free series matches); review each and update credits

- [x] 6.5 `/features/` catalog of every shipped feature with a filter, new pages "Find anything, fast" (command palette, voice) and "Discover and plan", AI match on the library page, palette capture; verify build, link test and 375px

- [x] 6.6 "Request a feature" / "Declare an issue" dialog, `/api/feedback` (checks, Turnstile, D1), mailer Worker (Cloudflare Email), privacy and cookie notes, README; verify unit tests, `tests/e2e/feedback.mjs`, and local .eml output

## 7. Integration

- [ ] 7.1 Chrome pass over all routes: no console errors, keyboard-only navigation, 375px without horizontal scroll; run `/impeccable audit` and `/impeccable polish` and fix findings
