# Tasks

## 1. Alternatives pages and structured data (website)

- [x] 1.1 Add `apps/site/src/data/alternatives.ts` (Plex, Jellyfin, Sonarr and Radarr, music server, NAS): slug, tool, title, intro, and the Compare page's job rows that apply. Move the Compare page's `tools` and `rows` into `src/data/compare.ts` so both read one list. Verify: `pnpm --filter site exec vitest run tests/site.test.ts` (a test that every alternatives row exists in the compare list).
- [x] 1.2 Add `src/pages/alternatives/[slug].astro`: a title and first heading naming the tool, the jobs table, Download and Compare buttons, working at phone width. Link every page from the end of the Compare page, and add them to the site search. Verify: `pnpm --filter site test` builds them, and a site test checks each page's title, its links, its presence in the sitemap and the search index, and that no page holds "faster", "better", "best", "users" or "popular".
- [x] 1.3 Move the `SoftwareApplication` structured data into a `src/lib/` helper with `softwareVersion` and `downloadUrl`, and emit it on the home page, the Download page and the alternatives pages. Verify: a vitest test of the helper, and a built-page check that the three page kinds carry it.
- [x] 1.4 Site e2e `apps/site/tests/e2e/alternatives.mjs`: from the Compare page, keyboard to an alternatives page, check its heading and that Download opens `/download/`, at desktop and phone width. Verify: the script passes in Chrome.
- [x] 1.5 `/impeccable audit` the alternatives pages and fix what it finds. Commit `feat(site): alternatives pages and app structured data`.

## 2. Release announcements

- [x] 2.1 `scripts/announce.mjs`: read a version's `CHANGELOG.md` section, build each network's text (version, lines cut on a whole line to Bluesky's 300 graphemes and Mastodon's 500 characters, an ellipsis when cut, the changelog link always kept). Verify: `node --test scripts/announce.test.mjs` (short notes, long notes, a missing section, a link never cut).
- [x] 2.2 Post: Mastodon `POST /api/v1/statuses` with `Idempotency-Key: lithium-<version>`; Bluesky session, a check of recent posts for the version, then the post with a link facet. Each network skipped without its secrets; failures printed and added to the step summary; the exit code is 0 unless the arguments are wrong. Verify: tests with a stubbed `fetch` (both posted, one skipped, one failing, Bluesky already posted).
- [x] 2.3 `announce` job in `lithium-production.yml` after `publish` (`continue-on-error: true`), with `BLUESKY_HANDLE`, `BLUESKY_APP_PASSWORD`, `MASTODON_URL`, `MASTODON_TOKEN`. Run `node --test scripts/*.test.mjs` in `lithium-ci.yml` (it also picks up `updater-json.test.mjs`). Document the secrets in `docs/RELEASING.md`. Verify: `actionlint`, and a dry run (`ANNOUNCE_DRY_RUN=1 node scripts/announce.mjs 0.9.4`) prints both posts. Commit `feat(release): announce each release on Bluesky and Mastodon`.

## 3. Release media

- [x] 3.1 `apps/site/scripts/release-media.mjs`: reuse `screenshots.mjs`'s setup (pull the shared part into a module both import), capture the five site screenshots, record a ≤ 20 s clip through Home → a title → playback, and make an MP4 and a README GIF with FFmpeg. No splash, banners or job pills. Verify: run it locally on a demo server from a release build (one at a time with the other sessions), and look at every capture.
- [x] 3.2 `media` job in `lithium-production.yml` after `publish` (`continue-on-error: true`): the release's Linux server archive, `demo-media.sh`, the script, `actions/upload-artifact` for 30 days, with the `TMDB_KEY` secret. Document the review step (check `credits.md`, then commit the pictures) in `docs/RELEASING.md`. Verify: `actionlint`, and a `workflow_dispatch` run on a branch gives the artifact. Commit `feat(release): capture each release's screenshots and clip for review`.

## 4. Install channels

- [x] 4.1 Container apps in `packaging/`: Unraid template (`unraid/lithium.xml`), CasaOS (`casaos/docker-compose.yml`), Umbrel (`umbrel/umbrel-app.yml` and `docker-compose.yml`), TrueNAS (`truenas/`): image `ghcr.io/element-3-labs/lithium:latest`, port 8730, `/data` and `/media`, license, website and repository. Verify: `node --test scripts/packaging.test.mjs` parses each and checks the fields; the compose file starts the server locally (`docker compose up`, first-run page answers, then `down`).
- [x] 4.2 Versioned templates (Homebrew cask, winget manifests, Flathub manifest) and `scripts/packaging.mjs <version> <assets-dir> <out-dir>` filling version, URLs and SHA-256. Verify: the test renders them from a fixture folder and checks each checksum and that the YAML/Ruby fields are filled.
- [x] 4.3 In `lithium-release.yml`, after the archives are uploaded: download the desktop files, run `packaging.mjs`, upload the rendered files to the draft release. Verify: `actionlint`; the next release holds them. Commit `feat(packaging): install files for NAS app stores, Homebrew, winget and Flathub`.
- [x] 4.4 Add an "Install from your NAS's app store, Homebrew or winget" section to `apps/site/src/content/docs/install.md` and the README, naming only channels that are live. Verify: `pnpm --filter site test`.
- [ ] 4.5 For each outside store (Unraid Community Apps, CasaOS, Umbrel, TrueNAS apps, a Homebrew tap, winget-pkgs, Flathub): ask the owner, then open its PR. Verify: each PR's link listed here.
  - CasaOS: https://github.com/IceWhaleTech/CasaOS-AppStore/pull/1240 (validator passes; waiting for review).
  - TrueNAS: https://github.com/truenas/apps/pull/7002 (draft) and issue https://github.com/truenas/apps/issues/7001.
  - Homebrew: own tap https://github.com/Element-3-Labs/homebrew-tap (homebrew-cask wants more notability first).
  - Waiting, in AGENTS.md "Reminders for the owner": Unraid and Umbrel (owner's call), winget (no Windows installer), Flathub (source build, history).

## 5. GitHub page

- [x] 5.1 README: the reviewed GIF from 3.1 at the top in place of the Home screenshot, with alt text. Verify: the GitHub page shows it (and the file is under 5 MB).
- [ ] 5.2 A 1280×640 social preview from `og-image.mjs` (`assets/social-preview.jpg`); the owner uploads it in the repository settings (GitHub has no API for it). Verify: the link preview of the repository shows it.
- [x] 5.3 Pick 5 small, self-contained open issues and label them `good first issue` (create issues from `TODO.md` if fewer exist), each with what to change and where. Verify: `gh issue list --label "good first issue"`. Done: #8 to #12, from the code's `shortcut:` notes (TODO.md had none small enough).

## 6. Launch kit

- [x] 6.1 `docs/launch/`: a Show HN post, r/selfhosted, r/homelab, an answer template for r/PleX and r/jellyfin "alternatives" threads, and selfh.st and awesome-selfhosted entries. Each says the place's self-promotion rules and when to post, leads with the media server and the apps, and makes no unmeasured claim. awesome-selfhosted marked "not before April 2027". Verify: the owner reads them; nothing is posted by a script.

## 7. Close

- [ ] 7.1 Full checks before the last commit (`pnpm typecheck && pnpm test`, site e2e, `node --test scripts/*.test.mjs`), then `/opsx:archive`.
