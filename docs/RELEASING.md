# Releasing Lithium

Work happens on `feature/*` and `fix/*` branches, merged into a `release/x.y.z`, which `forklift release publish` merges
into `main` (`forklift guide branches`). **Deploying is force-pushing `main` into `env/production`**
(`forklift deploy production`): that push releases and deploys.

| Workflow | Runs | Makes |
|---|---|---|
| **lithium-ci** (`.github/workflows/lithium-ci.yml`) | Pushes to `main`, pull requests, and inside lithium-production | The tests: Rust, web UI, Apple TV app, website, Home Assistant integration |
| **lithium-production** (`.github/workflows/lithium-production.yml`) | Pushes to `env/production` | The tests and every e2e script (lithium-e2e); then, for a new version, every app and server (lithium-release), published only if all built; then the website, deployed with links to that release |
| **lithium-branches** (`.github/workflows/lithium-branches.yml`) | Pull requests | Refuses one between branches that don't merge into each other (not those from forks) |
| **lithium-site** (`.github/workflows/lithium-site.yml`) | Called by lithium-production, or by hand to deploy only the website: `gh workflow run lithium-site.yml --ref main` (refused for commits that aren't on `main`) | The website's checks, then the site built with the download links of the latest published release (or the one lithium-production just published) and deployed to Cloudflare Pages. No app is built and no e2e script runs |
| **lithium-e2e** (`.github/workflows/lithium-e2e.yml`) | Inside lithium-production (or by hand, optionally only some scripts: `gh workflow run lithium-e2e.yml -f scripts="signout dictation"`) | Every e2e script of `apps/web/tests/e2e/` in Chrome, through `run.mjs`, split over 8 runners by how long each takes (`tests/e2e/lib/durations.json`), on a release build of the server; needs the repository secret `TMDB_KEY` (the fixture matches its titles). On a failure, the scripts' logs and screenshots are the run's `e2e-runs` artifact |
| **lithium-e2e-periodic** (`.github/workflows/lithium-e2e-periodic.yml`) | Every 6 hours on `main` and on the open release (the newest `release/*` pushed), only when the code changed since its last run (or by hand) | lithium-e2e, with a failed script run once more to tell a broken one from an unsteady one. Failures go to the issue "e2e failing on main" (or the release's name), closed once all pass. It never replaces a release's own run |
| **lithium-release** (`.github/workflows/lithium-release.yml`) | Called by lithium-production (or by hand, to retry a version) | A draft release `v<version>`: the app for macOS (Apple silicon, Intel), Windows and Linux, its update manifest, server archives, and the server's Docker image `ghcr.io/element-3-labs/lithium:<version>` |
| **lithium-announce** (`.github/workflows/lithium-announce.yml`) | By hand | A published release posted again, to the networks named (`announce`, below) |
| **lithium-ffmpeg** (`.github/workflows/lithium-ffmpeg.yml`) | By hand, once per FFmpeg version | Release `ffmpeg-<version>`: Lithium's LGPL `ffmpeg` and `ffprobe` for every platform, their licenses, `SHA256SUMS` |

**Saving compute:** on `main` and pull requests, lithium-ci runs only the suites a change touches
(none for docs). In production, the tests aren't run again when every suite already passed on that
exact commit on `main`. Each release compiles the server once per platform: on macOS and Windows x64
the app's copy is also packed as the server archive (`scripts/pack-server.sh`), then started on its own
from an empty folder (`scripts/check-server-archive.sh`: setup, scan, play; not on 32-bit Arm, which is
cross-built). Linux's archives
are built apart, on an old glibc (the manylinux_2_28 images; Ubuntu 20.04 for 32-bit Arm), so they run
on any distribution since 2018; Windows on Arm's too. The Docker image is made from Linux's archives.

**The gate:** each step of lithium-production needs the ones before it. A failed test, a failed e2e
script or a failed build stops everything after it: the release stays a draft (apps don't see it), and the website
isn't deployed.

**For now, releases are macOS and Linux only** (no Windows, while the apps are tested): lithium-release skips the Windows app and Windows on Arm server archive; its `shortcut:` comments say what to put back.

Platforms: macOS 12+ (Apple silicon and Intel), Windows 10+ (x64), Linux x64 (`.deb`, AppImage).
Server archives for those and for Linux arm64, Linux 32-bit Arm (armv7) and Windows on Arm; the
Docker image for `linux/amd64`, `linux/arm64` and `linux/arm/v7`. The Linux archives need glibc 2.28
(2.31 on armv7) and nothing else; the Windows programs carry their C runtime; the macOS archives'
programs are signed and notarized like the app (`scripts/macos-sign.sh`).

## Once: secrets

In the repository's **Settings → Secrets and variables → Actions**:

| Secret | What | Without it |
|---|---|---|
| `TAURI_SIGNING_PRIVATE_KEY` | The update key: the contents of `~/.tauri/lithium-updater.key` on the maintainer's Mac | **The release fails**: updates must be signed |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Its password: `~/.tauri/lithium-updater.key.password` | Same |
| `APPLE_CERTIFICATE` | The Developer ID Application certificate, exported as `.p12`, base64 (`base64 -i cert.p12`) | The Mac app isn't signed: macOS refuses to open it |
| `APPLE_CERTIFICATE_PASSWORD` | The `.p12`'s password | Same |
| `APPLE_SIGNING_IDENTITY` | e.g. `Developer ID Application: Your Name (TEAMID)` | Same |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | The Apple account, an app-specific password, the team id: for notarization | Signed but not notarized: macOS still warns (the server archives' programs aren't signed either) |
| `CLOUDFLARE_API_TOKEN` | A Cloudflare API token with **Cloudflare Pages: Edit** | The website isn't deployed (the step fails) |
| `CLOUDFLARE_ACCOUNT_ID` | The Cloudflare account id (dashboard sidebar) | Same |
| `BLUESKY_HANDLE` | Lithium's Bluesky handle (`lithium-stream.bsky.social`) | The release isn't posted on Bluesky (the job says so; the release is fine) |
| `BLUESKY_APP_PASSWORD` | An app password of that account (Settings → Privacy and security → App passwords), never its own password | Same |
| `MASTODON_URL` | The account's server, e.g. `https://mastodon.social` | The release isn't posted on Mastodon |
| `MASTODON_TOKEN` | A token from Preferences → Development → New application, with `write:statuses` and `write:media` only (`write:media` attaches the post's image) | Same |
| `X_CLIENT_ID`, `X_CLIENT_SECRET` | The OAuth 2.0 client of the app in the [X developer console](https://console.x.com) (type "Web app, automated app or bot", callback `http://127.0.0.1:8765/callback`). X's API is paid per call from prepaid credits: a post with a link is $0.20 | The release isn't posted on X |
| `X_REFRESH_TOKEN` | The @lithiumstream account's OAuth 2.0 refresh token, from authorizing the app once (scopes `tweet.read tweet.write users.read media.write offline.access`). X replaces it on every use: the `announce` job saves the new one here | Same; to authorize again (a token used but not saved): `X_CLIENT_ID=… X_CLIENT_SECRET=… node scripts/x-authorize.mjs` |
| `GH_SECRETS_TOKEN` | A fine-grained GitHub token for this repository only, with **Secrets: Read and write**: the `announce` job saves X's new refresh token with it | X posts once, then fails until authorized again |

And one variable (**Variables** tab; public, not a secret):

| Variable | What | Without it |
|---|---|---|
| `LITHIUM_DISCORD_APP_ID` | The id of Lithium's Discord application ([discord.com/developers](https://discord.com/developers/applications)), built into the desktop app for Discord's "Listening to". Upload an art asset named `lithium` in its Rich Presence assets: the status shows it. Local builds take it from the environment too | The desktop app has no Discord setting |

The update key's public half is in `apps/desktop/src-tauri/tauri.conf.json` (`plugins.updater.pubkey`).
**Keep the private key and its password safe, outside the repository**: losing them means installed
apps can't update any more (a new key needs a manual reinstall), and leaking them lets someone
sign an update.

The `announce` job posts each new release to Bluesky, Mastodon and X after the website shows it: the
version, its headlines from `CHANGELOG.md` and the link to its changelog (`scripts/announce.mjs`;
`ANNOUNCE_DRY_RUN=1 node scripts/announce.mjs <version>` prints the posts). A failed post is in the
run's summary and never fails the release. To post it again where it failed (X's account was
locked, a token refused…), run **lithium-announce** by hand (Actions → lithium-announce → Run workflow,
or `gh workflow run lithium-announce.yml -f version=<version> -f networks=x`): it posts only to the
networks named. Bluesky and X skip a release already posted; Mastodon only within the hour, so don't
name it again once it posted.

The Docker image needs no secret (the workflow's own token pushes it). **Once, after the first
release:** GitHub makes the package `lithium` private; make it public in the organization's
**Packages → lithium → Package settings → Change visibility**.

Windows signing (to avoid SmartScreen's warning) needs a code-signing certificate and
`bundle.windows.certificateThumbprint` or a signing command in `tauri.conf.json`: not set up yet.

## When FFmpeg changes (rarely)

1. Raise `FFMPEG_VERSION` and its SHA-256 in `scripts/ffmpeg/build.sh` (check the release's
   signature), and `VERSION` in `crates/lithium-server/src/tools.rs` (and its `DOWNLOADS`).
   `VERSION` is FFmpeg's version then Lithium's build of it (`9.1-2`): a new build of the same
   FFmpeg (other flags, other platforms) raises the build number, so it's a new release and servers
   already out keep downloading the files they pinned.
2. Run the **lithium-ffmpeg** workflow (Actions → lithium-ffmpeg → Run workflow). Untick
   **publish** to only try the builds.
3. Nothing else: when it has published the builds, it commits their SHA-256s to `main` as
   `crates/lithium-server/ffmpeg.sha256`. Release builds and servers accept only the files pinned
   there.

The `ffmpeg-<version>` release is public: a server without FFmpeg downloads its build from there.

## Each release

Before anything: **the release's branch is on GitHub from the day it opens**, and pushed again when work lands
in it (`git push origin release/<version>`). `lithium-e2e-periodic` then runs every e2e script on it every 6
hours, on GitHub's machines (no graphics card, slower than a Mac), and opens an issue for what fails. Before
publishing, its last run passed on the release's code: start one with
`gh workflow run lithium-e2e-periodic.yml --ref release/<version>` if not. 0.10.0's branch was never pushed: two
production runs failed on a script GitHub had never run.

Build the iPhone and Apple TV apps once the production run's tests have passed: a fix means building them again.

A build much slower than usual: look whether its `rust-cache` step says "No cache found" before running it
again. GitHub keeps 10 GB of caches and drops the ones unused for longest:
`gh api 'repos/Element-3-Labs/lithium/actions/cache/usage'` says how full it is. Keep it under 9 GB.

1. On the release's branch, set the version in `apps/desktop/src-tauri/tauri.conf.json`,
   `apps/desktop/src-tauri/Cargo.toml`, `apps/server-app/src-tauri/tauri.conf.json`,
   `apps/server-app/src-tauri/Cargo.toml` and the root `Cargo.toml` (`0.2.0`), then run
   `pnpm --filter @lithium/api-client generate` (the API description carries the version; CI checks it). Add the version's section to `CHANGELOG.md` (`## 0.2.0 — <date>`, what changed for the people who use it): it becomes the release's notes and the apps' update prompt. Commit, then `forklift release publish`, and push `main` and its tag.
2. Deploy: `forklift deploy production`, which force-pushes `main` into `env/production` once GitHub has the same `main`.
   That's the only way to deploy: `env/production` is always a copy of `main`, never committed on.
3. **lithium-production** runs: tests and builds side by side → release "Lithium 0.2.0" published (with
   `latest.json`, the desktop app's update feed, and `server-app.json`, the Lithium Server app's,
   written by `scripts/updater-json.mjs` from the bundles' signatures) → website deployed with
   links to it. Installed desktop apps see the update at their next start and offer to install
   it; Lithium Server apps install it on their own when nobody is watching. Every server archive is
   signed (`.sig`, with the same update key), so a server from the archive can update itself from
   About (`crates/lithium-server/src/api/server_update.rs`).
   After the website is deployed, **search engines are told the pages changed**: the deploy's
   last step sends every page of the sitemap to IndexNow (`apps/site/scripts/indexnow.mjs`;
   Bing, Yandex, Seznam, Naver). Google doesn't take IndexNow: it reads
   `https://lithium.stream/sitemap-index.xml`, registered in Google Search Console. Check the
   step's line in the run ("IndexNow: N pages sent, answer 200"). A failure doesn't stop the
   release: run `node apps/site/scripts/indexnow.mjs apps/site/dist` after a local `pnpm --filter site build`.
   **The release is announced** on Bluesky, Mastodon and X (the `announce` job, above), and **its
   screenshots and clip are captured** on its own server with the demo media (the `media` job:
   `apps/site/scripts/screenshots.mjs` then `release-clip.mjs`). They're kept 30 days on the run as
   `lithium-<version>-captures`: download them, check every title in them against
   `apps/site/src/content/legal/credits.md`, then copy the pictures to keep into
   `apps/site/src/assets/screenshots/` (and `lithium.gif` into `assets/` for the README) and commit.
   Nothing is committed or posted by the job itself.
4. **App Review demo server**: once the release is published, and before sending an iPhone or
   Apple TV build to App Review, put the demo server on the same version. Reviewers sign in to
   it (address and review account in App Store Connect → the version → App Review Information),
   and an app newer than its server shows them errors. It's the VPS `76.13.156.94`, user `root`, key
   `~/.ssh/lithium-demo`. The systemd service `lithium-demo` runs `/opt/lithium/current`, a
   link into `/opt/lithium/releases/`. The service sets `Environment=LITHIUM_USAGE=off`, so the
   demo server stays out of the usage numbers (add it with `systemctl edit lithium-demo` if missing):
   ```sh
   cd /opt/lithium/releases && curl -fsSLO https://github.com/Element-3-Labs/lithium/releases/download/v<version>/lithium-server-<version>-x86_64-unknown-linux-gnu.tar.gz
   tar xzf lithium-server-<version>-*.tar.gz && rm lithium-server-<version>-*.tar.gz && chown -R lithium:lithium .
   systemctl stop lithium-demo && rm -rf /opt/lithium/data-backup && cp -a /opt/lithium/data /opt/lithium/data-backup
   ln -sfn /opt/lithium/releases/lithium-server-<version>-x86_64-unknown-linux-gnu /opt/lithium/current && systemctl start lithium-demo
   ```
   Then check: `http://76.13.156.94:8730/api/v1/health` gives the new version, and the review
   account signs in and sees the Films and Music libraries. To go back, point `current` at the
   old release and copy `data-backup` back.
   The review notes ask reviewers to try Delete my account with a second account,
   `appreview-delete`. On the server, the `lithium-demo-accounts` timer runs
   [scripts/demo/keep-review-accounts.py](../scripts/demo/keep-review-accounts.py) every minute
   (installed as `/usr/local/bin/lithium-demo-accounts`): a deleted review account is created
   again with its password and the libraries, and a changed password is set back, so the reviewer
   signs in again within a minute or two. After changing the script, copy it there again. Its
   config, `/etc/lithium-demo/accounts.json` (root only), holds the owner's and both review
   accounts' passwords, as `~/.lithium-demo-credentials` does here (kept out of git; never paste
   them). Its log: `journalctl -u lithium-demo-accounts`.

A push to `env/production` without a new version runs the tests and every e2e script, then
deploys the website; the apps aren't rebuilt. **Only the website changed?** Skip all that:
`gh workflow run lithium-site.yml --ref main` deploys `main`'s website (its own checks only) with
the latest release's download links, in a few minutes. A version whose builds failed stays a draft: fix,
push again, and its draft is rebuilt.

## Locally

- `scripts/ffmpeg/build.sh`: builds FFmpeg for this machine (about 3 minutes on an M-series Mac).
- `scripts/ffmpeg/fetch.sh [triple]`: fetches the pinned build from the release instead.
- `scripts/desktop-sidecar.sh [desktop|server-app]`: builds the server for the app, and FFmpeg when it's missing.
- `pnpm build:server-app`: the Lithium Server app, unsigned. `scripts/server-app-icons.sh` redraws its icons.
- `pnpm --filter desktop exec tauri build --bundles app`: the Mac app, unsigned.
