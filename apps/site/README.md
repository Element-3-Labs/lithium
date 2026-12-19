# Lithium website

The public site: landing, feature pages, compare, download, donations and legal pages. Astro (static) + Tailwind v4, hosted on Cloudflare Pages, with Pages Functions for feedback. The site has no database: donations are made on GitHub Sponsors (github.com/sponsors/Element-3-Labs), and feedback goes out by email. Spec: `openspec/changes/marketing-website/` (later `openspec/specs/website`, `openspec/specs/donations`).

## Develop

```sh
pnpm --filter site dev          # pages; /api answers only while `pnpm dev:api` runs (below)
pnpm --filter site build
pnpm --filter site typecheck    # astro check + functions
pnpm --filter site test         # builds, then unit tests and link checks
```

With feedback, locally (secrets in `apps/site/.dev.vars`, never committed):

```sh
cd apps/site
printf 'TURNSTILE_SECRET=1x0000000000000000000000000000000AA\n' > .dev.vars
pnpm dev:mailer        # the mailer, sending real emails through Cloudflare (needs `pnpm exec wrangler login`)
pnpm dev:api           # in another terminal: the functions on :8788, which `pnpm dev` sends /api to
pnpm preview           # or instead: the built site with its functions on http://127.0.0.1:8788
```

End-to-end checks (Chrome): `tests/e2e/pages.mjs` (every route, console errors, phone width), `tests/e2e/cookies.mjs`, `tests/e2e/donate.mjs`, `tests/e2e/api-docs.mjs` (the API reference). Each file's header says how to run it.

## Deploy

Already set up: the Pages project `lithium-site` and the mailer Worker `lithium-mailer` (`pnpm exec wrangler deploy --config workers/mailer/wrangler.toml`).

```sh
pnpm deploy            # builds, then wrangler pages deploy dist --project-name lithium-site --branch main
```

Secrets of the Pages project (`pnpm exec wrangler pages secret put <NAME> --project-name lithium-site`): `TURNSTILE_SECRET`; `GITHUB_SPONSORS_TOKEN`, a classic token of an Element-3-Labs owner with `read:org` and `read:user`, which `/api/board` uses to read the sponsors (without it the donate page's supporters board says it isn't available); optionally `HIDDEN_SPONSORS`, GitHub logins kept off the board; `POSTHOG_USAGE_KEY`, the PostHog (EU) project key that `/api/usage` sends the servers' anonymous daily counts to (without it the counts are accepted and dropped).

Store links live in `src/data/downloads.ts`: fill a `href` and its "Coming soon" becomes a button.

## Feature requests and issue reports

The “Request a feature” and “Declare an issue” forms post to `/api/feedback`. Each message is checked, verified with Cloudflare Turnstile, then emailed to devops@lithium.stream by the mailer Worker. Nothing is stored; if sending fails, the visitor is told to try again.

Already set up in Cloudflare:

- **Turnstile**: widget "Lithium website" for lithium.stream. Its site key is in `src/components/FeedbackDialog.astro` (public); on localhost the page uses Cloudflare's always-pass test key instead.
- **Email Sending** on `notify.lithium.stream` (DNS records only under that subdomain: the root domain's MX and SPF stay with Infomaniak). The mailer sends from `website@notify.lithium.stream`.
- **devops@lithium.stream** is a verified destination address (Email Sending on the free plan only sends to verified addresses).
- **Local dev sends real emails too**: `pnpm dev:mailer` uses Cloudflare's real send binding (`remote = true`), and `wrangler pages dev` reaches it as `MAILER`.

## Screenshots

See `scripts/` (demo media and capture). Only public-domain and openly licensed works may appear; credit each one in `src/content/legal/credits.md`.

The link-preview card, `public/og.jpg`, is the home page's headline above `home.jpg`: retake it with `scripts/og-image.mjs` whenever `home.jpg` changes.

**Fixed choice, keep it in every new capture:** the music the device shots play is *The Simple Life* by Josh Woodward (CC BY, MusicBrainz release c428c3e2-6bcb-429f-9546-d7e11fec9f6c). Its warm amber cover gives the player and the app colours close to the site's own; cool covers (blue, purple) look wrong next to it. Don't swap it for another album when retaking screenshots.

Rules for every capture, decided with the product owner; keep them when retaking or adding screenshots:

- **Full of content, clean and elegant.** A row, a grid or a list shows several items, never a lone one. Fill the demo library until each screen looks lived in (half-watched films for Continue watching, songs played for Top listened).
- **No splash, no warnings, no job pills.** The launch splash (the animated logo), Home's "needs fixing" banner and the background-job pills at the top never appear, unless the capture is about them: each script removes `#splash` and hides the job pills before the page shows and, before capturing, waits for the server's background jobs to finish (no job chips) and answers "Got it" to every server warning. A new script does the same.
- **No Big Buck Bunny.** Its bright green and sky-blue poster clashes with the app's and the site's warm colours: it stays out of the demo media and every capture. Pick the other open films (Sintel, Tears of Steel, Elephants Dream, Cosmos Laundromat…).
- **No Brad Sucks.** The blue pixel cover of *Out of It* clashes with the warm colours; use Josh Woodward's *The Simple Life* for the album and player captures.
- **Only titles with real artwork.** Every film has its poster (and a backdrop where the screen shows one), every album its cover, every artist a picture. Leave out what has none: no drawn covers, no gradient placeholders, no blank tiles. Without a TMDB key, films get their artwork as local files (`poster.jpg`, `fanart.jpg`, `movie.nfo`) from Wikimedia Commons.
- **Nothing that isn't credited.** Block outside suggestions (e.g. TVmaze titles in Search) during captures, and check every image against `src/content/legal/credits.md`.
- **Nothing about the machine that captures.** No real CPU, memory or disk figures, folder paths, hostnames or router warnings (show the server's Activity tab, not Status or Collection; name the server, e.g. "Home"), no real names or addresses. Downloads not yet in a library have no artwork and show the machine's network state: keep them out of device shots.
- **History that looks lived in.** Send past plays as offline progress (`played_at`, `played_seconds` on `PUT /api/v1/items/{id}/progress`) so charts span the month.
- **A set-up app.** Dismiss the setup checklist and first-run hints, as anyone using Lithium for a while would have.
- **Music playing.** Where the music bar shows, a song plays (not paused); move between pages through the app, since a page load stops playback.
