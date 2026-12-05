# Lithium website

The public site: landing, feature pages, compare, download, donations and legal pages. Astro (static) + Tailwind v4, hosted on Cloudflare Pages, with Pages Functions for donations and feedback. The site has no database: Stripe holds donations, and feedback goes out by email. Spec: `openspec/changes/marketing-website/` (later `openspec/specs/website`, `openspec/specs/donations`).

## Develop

```sh
pnpm --filter site dev          # pages; /api answers only while `pnpm dev:api` runs (below)
pnpm --filter site build
pnpm --filter site typecheck    # astro check + functions
pnpm --filter site test         # builds, then unit tests and link checks
```

With donations and feedback, locally (secrets in `apps/site/.dev.vars`, never committed):

```sh
cd apps/site
printf 'STRIPE_SECRET_KEY=sk_test_…\nTURNSTILE_SECRET=1x0000000000000000000000000000000AA\n' > .dev.vars
pnpm dev:mailer        # the mailer, sending real emails through Cloudflare (needs `pnpm exec wrangler login`)
pnpm dev:api           # in another terminal: the functions on :8788, which `pnpm dev` sends /api to
pnpm preview           # or instead: the built site with its functions on http://127.0.0.1:8788
```

End-to-end checks (Chrome): `tests/e2e/pages.mjs` (every route, console errors, phone width), `tests/e2e/cookies.mjs`, `tests/e2e/donate.mjs`. Each file's header says how to run it.

## Deploy

Already set up: the Pages project `lithium-site` and the mailer Worker `lithium-mailer` (`pnpm exec wrangler deploy --config workers/mailer/wrangler.toml`).

```sh
pnpm deploy            # builds, then wrangler pages deploy dist --project-name lithium-site --branch main
```

Secrets of the Pages project (`pnpm exec wrangler pages secret put <NAME> --project-name lithium-site`): `TURNSTILE_SECRET`, `STRIPE_SECRET_KEY`, and optionally `HIDDEN_DONATIONS`.

Store links live in `src/data/downloads.ts`: fill a `href` and its "Coming soon" becomes a button.

## Feature requests and issue reports

The “Request a feature” and “Declare an issue” forms post to `/api/feedback`. Each message is checked, verified with Cloudflare Turnstile, then emailed to devops@lithium.stream by the mailer Worker. Nothing is stored; if sending fails, the visitor is told to try again.

Already set up in Cloudflare:

- **Turnstile**: widget "Lithium website" for lithium.stream. Its site key is in `src/components/FeedbackDialog.astro` (public); on localhost the page uses Cloudflare's always-pass test key instead.
- **Email Sending** on `notify.lithium.stream` (DNS records only under that subdomain: the root domain's MX and SPF stay with Infomaniak). The mailer sends from `website@notify.lithium.stream`.
- **devops@lithium.stream** is a verified destination address (Email Sending on the free plan only sends to verified addresses).
- **Local dev sends real emails too**: `pnpm dev:mailer` uses Cloudflare's real send binding (`remote = true`), and `wrangler pages dev` reaches it as `MAILER`.

## Moderating the supporters board

The board is read from Stripe (completed Checkout sessions made by this site), cached 5 minutes. To take an entry off it, add its Stripe Checkout session id (`cs_…`, in the Stripe dashboard) to the `HIDDEN_DONATIONS` secret, separated by commas, and redeploy:

```sh
pnpm exec wrangler pages secret put HIDDEN_DONATIONS --project-name lithium-site
```

## Screenshots

See `scripts/` (demo media and capture). Only public-domain and openly licensed works may appear; credit each one in `src/content/legal/credits.md`.
