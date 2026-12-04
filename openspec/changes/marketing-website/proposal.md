# Proposal

## Why

Lithium has no public face: nobody can learn what it does, that it is free and open source, or that it replaces a media server plus the *arr apps, an indexer proxy and a torrent client (G2). The project also has no way to receive money to cover its costs. A website that looks like the app, shows it with real screenshots and takes donations fixes both.

## What Changes

- New workspace app `apps/site`: a static Astro + Tailwind v4 site in the app's design language (DESIGN.md tokens), hosted on Cloudflare Pages.
- Landing page: what Lithium is, "free and open source, no account", "one app instead of six" (Plex/Jellyfin, Sonarr, Radarr, Lidarr, Prowlarr, a torrent client), feature grid, platforms, download and donate calls to action.
- Feature detail pages: library (FR-1, FR-10, FR-11), streaming (FR-4, FR-12, FR-14), automation (FR-5–FR-9), sharing and remote access (FR-15, G8), apps on every screen (G10, G12, G13).
- A compare page by capability, a download page with placeholder store links, credits, privacy, terms, cookies and legal (imprint) pages, a 404.
- A cookie banner that records the visitor's choice and gates any optional script.
- Donations: Stripe Checkout for any amount (CHF, EUR, USD), a webhook that records completed payments in Cloudflare D1, and a donor board of people who opted in, ranked by total given.
- Screenshot tooling: a script that seeds a demo server with open-licensed and public-domain media, and a Playwright script that captures the app's screens for the site.

## Capabilities

### New Capabilities
- `website`: the public marketing site — pages, content rules (no invented claims, content-neutral wording), cookie banner, download placeholders, accessibility, and the screenshot pipeline with open-licensed media.
- `donations`: donation checkout, payment recording from Stripe webhooks, and the opt-in donor board.

### Modified Capabilities
None. The server, web UI and apps do not change.

## Non-goals

- No analytics or tracking scripts (the banner only gates future ones).
- No real store links yet; download buttons are placeholders until the apps ship.
- No translations; English only.
- No recurring donations, donor accounts, or admin UI for moderation (hidden flag set with `wrangler d1`).
- No shared tokens package; the site copies the web UI's tokens.
- No benchmarks, user counts, testimonials or press — PRODUCT.md has no such evidence.

## Impact

- New: `apps/site` (Astro, Tailwind v4, Cloudflare Pages Functions, D1 migration, vitest tests, screenshot scripts, committed screenshots).
- New dev dependencies in the site only: `astro`, `@astrojs/check`, `tailwindcss`, `@tailwindcss/vite`, `wrangler`, `vitest`. Stripe is called over `fetch`, no SDK.
- Root `pnpm typecheck` / `pnpm test` now include the site.
- External services: Stripe account (secret key, webhook secret) and a Cloudflare Pages project with a D1 database, configured by the owner.
- The demo server for screenshots needs a TMDB API key.
