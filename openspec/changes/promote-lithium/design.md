# Design

## Context

See proposal.md, Why. The website and CI already cover part of this, and the design builds on them:
- The site (`apps/site`, Astro) already has a sitemap (`@astrojs/sitemap`), notifies search engines with IndexNow on each deploy (`scripts/indexnow.mjs`, `lithium-site.yml`), and puts `SoftwareApplication` structured data on the home page only (`layouts/Base.astro`). `src/data/version.ts` knows the release's version and its changelog anchor.
- The Compare page (`src/pages/compare.astro`) holds the job-by-job comparison and its rule: compare only the job each tool exists for, and make no speed, quality or popularity claims (PRODUCT.md, Evidence on Hand).
- `lithium-production.yml` runs `tested → ci, e2e → version → release → publish → site`. `publish` makes the draft release public. The release notes are the version's section of `CHANGELOG.md` (`lithium-release.yml`, "Release notes").
- The site's screenshots come from `apps/site/scripts/screenshots.mjs` on a demo server seeded by `demo-media.sh` (public-domain and openly licensed works only). Every capture is reviewed against `src/content/legal/credits.md` before it is used.
- The server image `ghcr.io/element-3-labs/lithium` is built for amd64, arm64 and armv7 and tagged `latest` on publish. The desktop app ships as `.dmg`, `.msi`, `.AppImage` and `.deb`.
- The first app release is from December 2026.

## Goals / Non-Goals

**Goals:**
- Everything that can run on its own runs in the existing workflows, after `publish`, and never holds or fails a release.
- No new runtime dependency: posting and capturing use `fetch`, Playwright and FFmpeg, which the repository already uses.

**Non-Goals:**
- Posting where automation is forbidden, scheduling posts, or tracking reach.
- Building the desktop app from source for Flathub in this change (see Risks).

## Decisions

### Alternatives pages: data in one file, one Astro route
`src/data/alternatives.ts` holds each page's slug, the tool it is about, its title, intro and the rows from the Compare page's job list that apply. `src/pages/alternatives/[slug].astro` renders them with the Compare page's components, and the Compare page links to each. Taking the rows from the same list keeps every page inside the Compare page's checked claims.
*Alternative*: one Markdown page each. Rejected: each would repeat the comparison and drift from it.

### Structured data: one helper used by three layouts
A helper in `src/lib/` builds the `SoftwareApplication` object (adding `softwareVersion` from `version.ts` and `downloadUrl` to `/download/`). `Base.astro` takes an `app` flag to emit it, set on the home page, the Download page and the alternatives pages. It is unit-tested in `site.test.ts`. Sitemap and IndexNow already include new pages: no change there.

### Announcements: one script, run after `publish`
`scripts/announce.mjs <version>` reads the version's section of `CHANGELOG.md` (the same awk rule as the release notes, ported to JS), builds the text (version, lines cut to fit, the link `https://lithium.stream/changelog/#v<version>`), then:
- **Mastodon**: `POST /api/v1/statuses` with `Idempotency-Key: lithium-<version>`, so a re-run within Mastodon's window doesn't post twice.
- **Bluesky**: `com.atproto.server.createSession` with an app password, then reads the account's recent posts and skips if one already names the version; otherwise `com.atproto.repo.createRecord` with a link facet for the URL (Bluesky counts graphemes: 300 max).

Each network is skipped when its secrets are missing. Errors are printed and written to `$GITHUB_STEP_SUMMARY`, and the step has `continue-on-error: true`. A new `announce` job in `lithium-production.yml` `needs: [version, publish]`. The text building and the cut are pure functions with a test (`scripts/announce.test.mjs`, run with the root tests like `updater-json.test.mjs`).
*Alternative*: a marketplace action per network. Rejected: two third-party actions holding secrets, for two HTTP calls.

### Release media: the screenshot script on the released server
`apps/site/scripts/release-media.mjs` reuses `screenshots.mjs`'s setup (demo user, libraries from `demo-media.sh`) against the Linux server archive from the release, adds a Playwright `recordVideo` pass through Home → a title → playback (≤ 20 s), and turns it into an MP4 and a README GIF with FFmpeg. A `media` job in `lithium-production.yml` after `publish` uploads them with `actions/upload-artifact` (kept 30 days), and is `continue-on-error`. The review and the commit stay with a person, as the credits rule requires. It needs the `TMDB_KEY` secret the e2e job already uses.

### Install channels: templates in `packaging/`, versioned files rendered per release
- **Container apps** (`packaging/unraid/lithium.xml`, `packaging/casaos/docker-compose.yml`, `packaging/umbrel/`, `packaging/truenas/`): use `ghcr.io/element-3-labs/lithium:latest`, port 8730, `/data` and `/media` volumes. No per-release change.
- **Versioned** (`packaging/homebrew/lithium.rb.tmpl`, `packaging/winget/*.yaml.tmpl`, `packaging/flathub/*.yml.tmpl`): `scripts/packaging.mjs <version> <dir>` fills version, URLs and SHA-256 from the release's files and writes them to a folder that the release job uploads as release assets. Sending them out is a manual, per-channel PR.
- A test (`scripts/packaging.test.mjs`) parses every template and file (XML, YAML), checks required fields, and checks the rendered checksums against a fixture.
*Alternative*: a workflow commit bumping versions on `main`. Rejected: `main` gets bot commits and conflicts with the sessions working on it.

### GitHub page and launch kit
The README's top picture becomes the reviewed GIF. The social preview image reuses `apps/site/public/og.jpg` (1200×630; GitHub asks for 1280×640, so `og-image.mjs` renders one at that size). It can only be set in the repository's settings page, so it is a task for the owner. `good first issue` labels are set with `gh issue edit`. Launch posts live in `docs/launch/` (one Markdown file per place), written for each audience, leading with the media server and the apps.

### No app feature, so no e2e script or catalog entry
None of this changes the apps: there is no feature for `apps/web/tests/e2e/` or the website's feature catalog. Site pages are covered by the site's tests (`apps/site/tests/site.test.ts`, which builds and checks pages) and the existing site e2e checks in `apps/site/tests/e2e`.

## Risks / Trade-offs

- [An alternatives page drifts into claims] → rows come only from the Compare page's list, and a site test checks no alternatives page contains words like "faster", "better", "users" or "best".
- [Bluesky and Mastodon change their APIs] → posting is optional and never fails the release; the summary shows the failure.
- [A capture shows an uncredited work] → captures are never published by the workflow; the reviewer checks them against `credits.md`.
- [Flathub prefers building from source, and may refuse a repack of the `.deb`] → the manifest uses the `.deb` with `extra-data` only if Flathub accepts it; otherwise a source build is a follow-up change. The template is still useful for a self-hosted Flatpak repository.
- [NAS stores and package indexes review slowly or ask for changes] → each submission is a separate PR the owner agrees to; their answers come back as follow-ups.
- [Content-neutral posture] → posts, pages and store descriptions describe a media server with a built-in download engine; no trackers, sites or titles. Some places (subreddits, directories) may still refuse it: the launch kit notes each place's rules.
- [awesome-selfhosted asks for a first release at least 4 months old] → that draft waits until April 2027.

## Migration Plan

Nothing to migrate. The owner adds the four announcement secrets when ready; until then the `announce` job skips. Rollback: remove the jobs; the pages and files are standalone.
