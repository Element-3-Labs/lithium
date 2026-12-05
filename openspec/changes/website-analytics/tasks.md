# Tasks

## 1. Site
- [x] 1.1 The PostHog loader in `Base.astro`, gated by the cookie banner, plus the click listener (downloads, calls to action, outbound links).
- [x] 1.2 `track()` (queued until PostHog loads) and `releaseAsset()`. Events in donate, thanks, 404, feedback and docs.
- [x] 1.3 Decline after Accept: opt out and delete PostHog's local storage.
- [x] 1.4 Privacy policy, cookie policy, banner and footer.

## 2. GitHub totals
- [x] 2.1 `scripts/download-counts.mjs` and `.github/workflows/download-counts.yml`.

## 3. PostHog
- [x] 3.1 Project settings match the policy: no recording, heatmaps, autocapture or surveys; IPs discarded.
- [x] 3.2 The "Lithium website" dashboard.

## 4. Checks
- [x] 4.1 Unit tests (installer names, consent-gated script), typecheck, e2e `analytics.mjs`, `cookies.mjs` and `pages.mjs`.
