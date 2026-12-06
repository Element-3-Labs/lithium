## Why
Donations should reach the project without the maintainer's identity showing to donors. Stripe made the maintainer the merchant. Open Collective needed a fiscal host that hasn't approved the collective. GitHub Sponsors, already set up for the Element-3-Labs organization, takes the payment as GitHub: card statements and receipts say GitHub, and the organization's members are private.

## What Changes
- The donate page keeps its USD amount picker, now in whole dollars, and sends the donor to `github.com/sponsors/Element-3-Labs/sponsorships` with a one-time frequency and the amount. It also works without JavaScript, with the chosen preset.
- Public or private sponsorship is chosen on GitHub. A donor needs a GitHub account.
- The site's supporters board, its `/api/board` function and the `HIDDEN_BACKERS` secret go. The page links to the GitHub Sponsors page, which lists public sponsors. Reading sponsors from GitHub's API would need a token, and GitHub shares no messages.
- The thank-you page goes: GitHub doesn't send donors back to the site.
- Privacy, cookie and terms pages name GitHub Sponsors. Stripe's checkout, key and production workflow step are gone.
- Supersedes `donations-usd` and `donations-private-amount`, and replaces the unshipped Open Collective version of this change.

## Impact
- `apps/site`: the donate page, the home page's donate copy, legal pages, README and tests. Removed: `functions/api/board.ts`, `functions/lib/board.ts`, `src/pages/donate/thanks.astro`, `tests/donations.test.ts`.
- `.github/workflows/lithium-production.yml` and `docs/RELEASING.md`: Stripe removed.
- Until GitHub approves the Sponsors profile, its pages return 404 to the public: deploy only after approval.
