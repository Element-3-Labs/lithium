# Lithium website

The public site: landing, feature pages, compare, download, donations and legal pages. Astro (static) + Tailwind v4, hosted on Cloudflare Pages, with Pages Functions and a D1 database for donations. Spec: `openspec/changes/marketing-website/` (later `openspec/specs/website`, `openspec/specs/donations`).

## Develop

```sh
pnpm --filter site dev          # pages only, no donation functions
pnpm --filter site build
pnpm --filter site typecheck    # astro check + functions
pnpm --filter site test         # builds, then unit tests and link checks
```

With donations, locally (Stripe test keys in `apps/site/.dev.vars`, never committed):

```sh
cd apps/site
printf 'STRIPE_SECRET_KEY=sk_test_…\nSTRIPE_WEBHOOK_SECRET=whsec_…\n' > .dev.vars
pnpm exec wrangler d1 migrations apply lithium-donations --local
pnpm build && pnpm exec wrangler pages dev dist --port 8788
stripe listen --forward-to http://127.0.0.1:8788/api/stripe-webhook   # prints the whsec_ to use
```

End-to-end checks (Chrome): `tests/e2e/pages.mjs` (every route, console errors, phone width), `tests/e2e/cookies.mjs`, `tests/e2e/donate.mjs`. Each file's header says how to run it.

## Deploy (once)

1. `pnpm exec wrangler d1 create lithium-donations` and put the printed id in `wrangler.toml`.
2. `pnpm exec wrangler d1 migrations apply lithium-donations --remote`
3. Create the Pages project from this repo: root `apps/site`, build `pnpm build`, output `dist`. Bind D1 as `DB`.
4. Secrets: `pnpm exec wrangler pages secret put STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`.
5. In Stripe, add a webhook to `https://<domain>/api/stripe-webhook` for `checkout.session.completed` and `checkout.session.async_payment_succeeded`.
6. Set the real domain in `astro.config.mjs` and the operator details in `src/content/legal/legal.md`.

Store links live in `src/data/downloads.ts`: fill a `href` and its "Coming soon" becomes a button.

## Feature requests and issue reports

The “Request a feature” and “Declare an issue” forms post to `/api/feedback`. Each message is checked, verified with Cloudflare Turnstile, saved in D1 (`feedback` table), then emailed to devops@lithium.stream by the mailer Worker.

Already set up in Cloudflare:

- **Turnstile**: widget "Lithium website" for lithium.stream. Its site key is in `src/components/FeedbackDialog.astro` (public); on localhost the page uses Cloudflare's always-pass test key instead.
- **Email Sending** on `notify.lithium.stream` (DNS records only under that subdomain: the root domain's MX and SPF stay with Infomaniak). The mailer sends from `website@notify.lithium.stream`.
- **devops@lithium.stream** added as a destination address: it must be verified once with the link Cloudflare emailed to it.

Still to do when the site is deployed:

1. `pnpm exec wrangler pages secret put TURNSTILE_SECRET` with the widget's secret key (Cloudflare dashboard → Turnstile → Lithium website).
2. Deploy the mailer: `pnpm exec wrangler deploy --config workers/mailer/wrangler.toml`. The Pages project binds it as `MAILER` (`wrangler.toml`). Until then, messages are only saved.
3. `pnpm exec wrangler d1 migrations apply lithium-donations --remote`

Read what came in, including anything not mailed yet:

```sh
pnpm exec wrangler d1 execute lithium-donations --remote --command \
  "SELECT created_at, kind, email, mailed, fields FROM feedback ORDER BY created_at DESC LIMIT 20"
```

Locally: run `pnpm exec wrangler dev --config workers/mailer/wrangler.toml --port 8790` next to `wrangler pages dev`; each email is written as an .eml file and its path printed.

## Moderating the supporters board

Hide a donation (its name, message and amount leave the board; the record stays for accounting):

```sh
pnpm exec wrangler d1 execute lithium-donations --remote --command \
  "SELECT id, name, message FROM donations WHERE name LIKE '%…%'"
pnpm exec wrangler d1 execute lithium-donations --remote --command \
  "UPDATE donations SET hidden = 1 WHERE id = 'cs_…'"
```

The board is cached for 5 minutes.

## Screenshots

See `scripts/` (demo media and capture). Only public-domain and openly licensed works may appear; credit each one in `src/content/legal/credits.md`.
