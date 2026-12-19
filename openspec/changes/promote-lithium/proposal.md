# Proposal

## Why

Lithium is public, released (v0.9.4) and installable everywhere, but almost nobody knows it exists: the repository has 2 stars and the project has no users yet (PRODUCT.md, Evidence on Hand). People who want a Plex or Jellyfin alternative find one by searching for it, by browsing their NAS's app store, or by reading self-hosting communities. Lithium is on none of those paths. Each release is also a moment worth telling people about, and today nothing goes out.

The goal is to make Lithium findable and easy to try with work that runs on its own once set up, and to prepare by hand only what communities forbid automating (posting to Reddit and Hacker News).

## What Changes

- **Website pages people search for**: one page per alternative people look for ("Plex alternative", "Jellyfin alternative", "Sonarr and Radarr in one app", "a music server for Subsonic and Jellyfin apps", "for a NAS"; an Apple TV page waits for the Apple TV app), built from the facts the Compare page already holds, with no invented claims. The structured data that describes Lithium (today only on the home page) also gets the latest version and its download page, and the alternatives pages say which app they are about.
- **Release announcements**: when a release is published, the production workflow posts its notes (a short summary and a link to the changelog) to Bluesky and Mastodon. Each network is posted to only when its secret is set; a failed post never fails the release.
- **Release media for review**: each release captures fresh screenshots and a short clip of the main screens on a demo server, and attaches them to the workflow run for a person to review. Nothing is committed or published without that review, because only credited works may appear in captures.
- **Install channels**: files for the channels people install self-hosted apps from, kept in the repo and updated with each release: an Unraid template, a CasaOS and an Umbrel app, a TrueNAS app, a Homebrew cask, a winget manifest and a Flathub manifest. Sending each one to its outside store or index is a pull request made only with the owner's OK.
- **GitHub page**: the README opens with a short GIF of the app, the repository gets a social preview image, and a few small issues are labelled `good first issue`.
- **Launch kit**: drafts of a Show HN post and community posts (r/selfhosted, r/homelab, r/PleX and r/jellyfin "alternatives" threads, and directories like selfh.st and awesome-selfhosted), written for each audience, posted by the owner by hand.

## Non-goals

- No automated posting to Reddit, Hacker News or any place whose rules forbid it, and no voting, comments or accounts run by a script.
- No claims that aren't measured: no user counts, speed or quality comparisons, or testimonials (PRODUCT.md, Evidence on Hand). Alternatives pages compare jobs done, as the Compare page does.
- No content: posts and pages lead with the media server and the apps. Torrents are described as the built-in download engine, never with trackers, sites or titles (PRD §10, content-neutral core).
- No paid ads, analytics tracking or mailing list.
- awesome-selfhosted is not sent before it accepts the project (its rules ask for a first release at least 4 months old: April 2027).

## Capabilities

### New Capabilities
- `release-announcements`: posting a published release's notes to Bluesky and Mastodon from CI.
- `release-media`: capturing a release's screenshots and clip on a demo server for review.
- `install-channels`: the install files for app stores and package managers, kept in the repo and updated each release.

### Modified Capabilities
- `website`: alternatives pages, and structured data with the version and the download page.

## Impact

- `apps/site`: new `src/pages/alternatives/` pages and their data, `layouts/Base.astro` structured data, catalog and sitemap (automatic), site tests.
- `.github/workflows/lithium-production.yml`: an `announce` job after `publish`, and a `media` job; `lithium-release.yml` or a new step fills the install files' version and checksums.
- New `scripts/announce.mjs` (with a test) and `apps/site/scripts/release-media.mjs` (reusing `screenshots.mjs` and `demo-media.sh`).
- New `packaging/` folder: unraid, casaos, umbrel, truenas, homebrew, winget, flathub.
- `README.md`, `assets/`, the repository's settings (social preview, labels) through `gh`.
- New `docs/launch/` drafts.
- Secrets the owner sets once: `BLUESKY_HANDLE`, `BLUESKY_APP_PASSWORD`, `MASTODON_URL`, `MASTODON_TOKEN`.
- PRD: §10 (legal posture, content-neutral), G7 (first run to playback in 5 minutes: the install channels shorten it).
