# Proposal

## Why

The website lags the product and over-claims in two places. The full download client (weekly speed schedule, watch folder, alerts, drop a torrent anywhere), dictation, spoken replies, per-profile languages, the AI match review and self-updating apps are missing or one line long. The site says AGPL-3.0 and "open source" while the repository is licensed FSL-1.1-ALv2, and it presents TV apps and casting targets that haven't shipped as available.

## What Changes

- A new Downloads feature page, a home highlight and catalog entries for the download client.
- Voice and languages, AI match review, self-updating desktop apps and in-app feedback added to their feature pages and the catalog.
- License wording: FSL-1.1-ALv2, source available, each version becomes Apache 2.0 two years after release (home, footer, terms, download page, chips).
- TV apps (Android TV, Google TV, Fire TV, Apple TV, Samsung, LG, Xbox) marked "Coming"; desktop and browser shown as available. Claims of external download clients removed (not supported).
- Two new screenshots: downloads and the speed schedule.

## Non-goals

- New page templates, i18n, or deploying the site (only when asked).

## Capabilities

### New Capabilities

### Modified Capabilities
- `website`: content reflects the shipped product and its license.

## Impact

`apps/site/src/{pages/index.astro, data/{catalog,site}.ts, components/icons.ts, content/features/*.yaml, layouts/Base.astro, content/legal/{terms,credits}.md, pages/download.astro}`, `apps/site/scripts/screenshots.mjs`, `apps/site/tests/site.test.ts`.
