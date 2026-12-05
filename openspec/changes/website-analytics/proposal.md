# Proposal

## Why

We don't know how the website is used: which pages people read, where they come from, what they download for which platform, or where donations stop. GitHub counts release downloads but nobody looks at them.

## What Changes

- PostHog (EU) on the website, loaded only after **Accept** in the existing cookie banner:
  - page views, with referrer, country and browser;
  - how far each page is read;
  - explicit events: `download_clicked` (platform, arch, format, version), `cta_clicked`, `outbound_clicked`, `donate_started` (amount), `donate_completed`, `feedback_opened`, `feedback_sent`, `docs_server_set` (platform only), `page_not_found`.
  - No autocapture, no recording, no cookies: its identifier lives in local storage and is deleted on Decline.
- A daily GitHub Action sends every release file's GitHub download count to PostHog (`github_downloads`), so totals include downloads made outside the site.
- The privacy policy, cookie policy, cookie banner and footer say what is counted, and no longer promise "no tracking".
- A "Lithium website" dashboard in PostHog: visits, top pages, referrers, countries, downloads, the donation funnel, feedback, reading depth, outbound links and 404s.

## Non-goals

- Counting visitors who decline, cookieless tracking, or session recording.
- Analytics in the Lithium apps (they send nothing).

## Capabilities

### Modified Capabilities
- `website`: optional, consent-gated analytics, and GitHub download totals.

## Impact

- `apps/site`:
  - `Base.astro`, `CookieBanner.astro`, the donate, 404, feedback and docs scripts;
  - `src/lib/track.ts` and `src/lib/releaseAsset.ts`;
  - the legal pages;
  - tests;
  - `scripts/download-counts.mjs`.
- `.github/workflows/download-counts.yml`.
