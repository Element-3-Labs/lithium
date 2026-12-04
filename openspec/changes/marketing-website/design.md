# Design

## Context

There is no website today. The web UI (`apps/web`, React + Vite + Tailwind v4) defines the design language in `apps/web/src/styles.css` and DESIGN.md; `packages/tokens` is only a README. The e2e scripts in `apps/web/tests/e2e/` already drive the app with `playwright-core` in Chrome, and the server tests make tiny media files with ffmpeg `lavfi` (`crates/lithium-server/tests/it/downloads.rs`). See proposal.md for the why; the specs for behavior.

## Goals / Non-Goals

**Goals:**
- A static site that costs nothing to host and has one small server-side piece (donations).
- Look like the app: same tokens, type and components, without importing the web UI's React code.
- Screenshots reproducible from scripts.

**Non-Goals:**
- Sharing components between the site and the web UI.
- A CMS; content lives in Markdown in the repo.

## Decisions

- **Astro, static output, in `apps/site`.** Multi-page, Markdown content collections, zero JS by default, good SEO. Alternative: Vite + React SPA like the app — needs prerendering for SEO and ships JS for static text. A separate repo was rejected to keep docs and screenshots next to the code they describe.
- **Tokens copied into `apps/site/src/styles/site.css`** (`@theme` from the web UI's styles.css). Extracting `packages/tokens` now would touch the web UI for no user-visible gain. Marked `shortcut:` in the file.
- **Cloudflare Pages + Pages Functions, no database** (owner's decision). Static hosting, functions under `apps/site/functions/api/`. Stripe holds donations; feedback is only emailed. Alternatives: Ko-fi/Open Collective (less control over the form and board), a Lithium-hosted server (contradicts "no central Lithium service" spirit and needs ops).
- **Stripe via `fetch`, no SDK.** Two calls: create a Checkout Session (form-encoded POST), and list completed sessions for the board. No webhook.
- **Pure logic in `functions/lib/`** — `validateDonation`, `verifyStripeSignature`, `rankBoard` — tested with vitest; the request handlers stay thin.
- **Board from Stripe:** completed, paid sessions with `metadata.source = lithium-website`, read in pages of 100 (up to 1,000), ranked in JS, cached 5 minutes with the Cache API. Hidden entries: session ids in the `HIDDEN_DONATIONS` secret.
- **Feedback by email:** a mailer Worker with the `send_email` binding (Cloudflare Email Sending on notify.lithium.stream), called through a service binding.
- **Board currency:** totals converted to CHF with a static rate table in `functions/lib/rates.ts` (`shortcut:` — replace with a rate source if non-CHF volume grows). Grouping by display name, case-insensitive, trimmed. Response cached 5 minutes (`Cache-Control`).
- **Board rendering:** fetched client-side on `/donate` by a small inline script so the static page stays static; the form is a plain `<form>` whose script posts JSON and redirects, with server error messages shown inline.
- **Cookie banner:** inline script in the base layout, choice in `localStorage` (`lithium-consent`), footer "Cookie settings" button reopens it. Optional scripts are `<script type="text/plain" data-consent>` and are activated only on accept. Nothing optional ships now.
- **Screenshots:** `apps/site/scripts/demo-media.sh` writes 2-second lavfi files with match-friendly names (`Sintel (2010)/Sintel (2010).mkv`, `Artist/Album/01 Track.flac`) into a data folder passed as an argument; `apps/site/scripts/screenshots.mjs` signs in like `home.mjs`, visits each screen at 1440×900 @2x, saves PNG into `apps/site/src/assets/screenshots/`; Astro's `<Image>` emits WebP/AVIF sizes at build. Demo media list: Blender Foundation open movies (CC-BY), public-domain films (Nosferatu 1922, The General 1926, Night of the Living Dead 1968, The Kid 1921, Plan 9 from Outer Space), CC-licensed music. Each title is checked before use; doubtful ones are dropped.

## Risks / Trade-offs

- [TMDB artwork for public-domain films may be a newer, copyrighted poster] → review each capture; where a poster is not clearly free, set custom artwork from the film's own frames or drop the title.
- [Stripe metadata is visitor-controlled] → re-validated when the board reads it (length, control chars); board renders text, never HTML.
- [Abusive display names or messages on a public board] → `HIDDEN_DONATIONS` secret, documented in the site README; board shows only opted-in entries.
- [Static FX rates drift] → amounts are only used for ranking; the board labels totals as approximate CHF.
- [Name collisions merge different people] → accepted; ranking is by display name, documented on the board.
- [Placeholder download buttons look broken] → rendered as disabled-looking "Coming soon", links centralized in `src/data/downloads.ts`.

## Migration Plan

1. Pages project `lithium-site` (deploy with `pnpm deploy`), mailer Worker `lithium-mailer`.
2. Secrets `STRIPE_SECRET_KEY`, `TURNSTILE_SECRET`, optional `HIDDEN_DONATIONS`.
3. Test mode first; switch keys to live once a test donation shows on the board. Rollback: remove the Pages project; nothing else depends on it.

## Open Questions

- Final domain and the imprint's legal entity/contact details (placeholders until provided).
- Which CC music albums to use — picked during the screenshot task by checking MusicBrainz matches and licenses.
