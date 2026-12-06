## Why
With Stripe, the project's maintainer is the merchant: their identity and phone end up on card statements and receipts. On Open Collective, the fiscal host (Open Source Collective) receives donations as the legal seller, so nothing customers see points back to a person.

## What Changes
- The donate page keeps its USD amount picker and sends the donor to `opencollective.com/lithium-stream/donate` with the amount, a one-time interval and a redirect back to `/donate/thanks/`.
- Display name, message and visibility are chosen on Open Collective (profile name, public message, incognito). The "Keep my amount private" option goes: Open Collective publishes amounts.
- The supporters board reads the collective's public backers from Open Collective's GraphQL API (no key). Incognito backers are counted, not listed. `HIDDEN_BACKERS` (profile slugs) replaces `HIDDEN_DONATIONS`.
- Stripe goes: the checkout function, `STRIPE_SECRET_KEY`, its production workflow step. Donations made through Stripe no longer show on the board.
- Privacy, cookie and terms pages name Open Collective.
- Supersedes `donations-usd` and `donations-private-amount`.

## Impact
- `apps/site`: donate and thanks pages, `functions/api/board.ts`, `functions/lib/board.ts`, `functions/lib/text.ts` (from `donation.ts`), legal pages, README, tests.
- `.github/workflows/lithium-production.yml`, `docs/RELEASING.md`.
