# Proposal

## Why

What changed in each release is written for the people who use Lithium, in the root `CHANGELOG.md`, but it is only readable on GitHub: the header's version pill and the download page's "What's new" link go to a GitHub release page, and there is no page listing every release. The website should show it, in its own design, next to the download.

No PRD requirement covers the website's changelog; this extends the `marketing-website` change's website capability.

## What Changes

- A **Changelog** page at `/changelog/`, built from `CHANGELOG.md` when the site is built: one section per release, newest first, with its version, date and its New / Fixed lists, each with its own link (`/changelog/#v0.5.2`).
- It lists only releases up to the version the site announces: a section added for a release still being prepared doesn't show before it ships.
- The header's version pill and the download page's "What's new in X" link go to that release's section on this page instead of GitHub.
- The footer's Project column links to it, and the site search finds it.

## Capabilities

### New Capabilities
- `website`: the capability the in-flight `marketing-website` change introduces (not archived yet, so `openspec/specs/` has no `website` spec). This change adds the changelog page to it.

### Modified Capabilities
None in `openspec/specs/`.

## Non-goals

- A second source of release notes: `CHANGELOG.md` stays the one place they're written (`docs/RELEASING.md`).
- An RSS feed, or "what's new" inside the apps (the apps' update prompt already shows the release's notes).
- Changing how GitHub releases get their notes.

## Impact

- New `apps/site/src/pages/changelog.astro` and a small parser in `apps/site/src/lib/` (or `data/`), with unit tests.
- `apps/site/src/data/version.ts` (`releaseNotes` points to the page), `src/layouts/Base.astro` (footer link), `src/pages/download.astro` (unchanged call, new target), `src/pages/search.json.ts` if pages are listed by hand.
- e2e: `apps/site/tests/e2e/pages.mjs` (or a new `changelog.mjs`).
