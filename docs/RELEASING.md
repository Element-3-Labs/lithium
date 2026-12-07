# Releasing Lithium

Work happens on `main`. **Deploying is force-pushing `main` into `env/production`**
(`git push --force origin main:env/production`): that push releases and deploys.

| Workflow | Runs | Makes |
|---|---|---|
| **lithium-ci** (`.github/workflows/lithium-ci.yml`) | Pushes to `main`, pull requests, and inside lithium-production | The tests: Rust, web UI, Apple TV app, website |
| **lithium-production** (`.github/workflows/lithium-production.yml`) | Pushes to `env/production` | The tests; then, for a new version, every app and server (lithium-release), published only if all built; then the website, deployed with links to that release |
| **lithium-release** (`.github/workflows/lithium-release.yml`) | Called by lithium-production (or by hand, to retry a version) | A draft release `v<version>`: the app for macOS (Apple silicon, Intel), Windows and Linux, its update manifest, and server archives |
| **lithium-ffmpeg** (`.github/workflows/lithium-ffmpeg.yml`) | By hand, once per FFmpeg version | Release `ffmpeg-<version>`: Lithium's LGPL `ffmpeg` and `ffprobe` for every platform, their licenses, `SHA256SUMS` |

**Saving compute:** on `main` and pull requests, lithium-ci runs only the suites a change touches
(none for docs). In production, the tests aren't run again when every suite already passed on that
exact commit on `main`. Each release compiles the server once per platform: the app's copy is also
packed as the server archive (`scripts/pack-server.sh`).

**The gate:** each step of lithium-production needs the ones before it. A failed test or a failed
build stops everything after it: the release stays a draft (apps don't see it), and the website
isn't deployed.

Platforms: macOS 12+ (Apple silicon and Intel), Windows 10+ (x64), Linux x64 (`.deb`, AppImage),
and server archives for Linux x64 and arm64 too.

## Once: secrets

In the repository's **Settings → Secrets and variables → Actions**:

| Secret | What | Without it |
|---|---|---|
| `TAURI_SIGNING_PRIVATE_KEY` | The update key: the contents of `~/.tauri/lithium-updater.key` on the maintainer's Mac | **The release fails**: updates must be signed |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Its password: `~/.tauri/lithium-updater.key.password` | Same |
| `APPLE_CERTIFICATE` | The Developer ID Application certificate, exported as `.p12`, base64 (`base64 -i cert.p12`) | The Mac app isn't signed: macOS refuses to open it |
| `APPLE_CERTIFICATE_PASSWORD` | The `.p12`'s password | Same |
| `APPLE_SIGNING_IDENTITY` | e.g. `Developer ID Application: Your Name (TEAMID)` | Same |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | The Apple account, an app-specific password, the team id: for notarization | Signed but not notarized: macOS still warns |
| `CLOUDFLARE_API_TOKEN` | A Cloudflare API token with **Cloudflare Pages: Edit** | The website isn't deployed (the step fails) |
| `CLOUDFLARE_ACCOUNT_ID` | The Cloudflare account id (dashboard sidebar) | Same |

The update key's public half is in `apps/desktop/src-tauri/tauri.conf.json` (`plugins.updater.pubkey`).
**Keep the private key and its password safe, outside the repository**: losing them means installed
apps can't update any more (a new key needs a manual reinstall), and leaking them lets someone
sign an update.

Windows signing (to avoid SmartScreen's warning) needs a code-signing certificate and
`bundle.windows.certificateThumbprint` or a signing command in `tauri.conf.json`: not set up yet.

## When FFmpeg changes (rarely)

1. Raise `FFMPEG_VERSION` and its SHA-256 in `scripts/ffmpeg/build.sh` (check the release's
   signature), and `VERSION` in `crates/lithium-server/src/tools.rs`.
2. Run the **lithium-ffmpeg** workflow (Actions → lithium-ffmpeg → Run workflow).
3. Nothing else: when it has published the builds, it commits their SHA-256s to `main` as
   `crates/lithium-server/ffmpeg.sha256`. Release builds and servers accept only the files pinned
   there.

The `ffmpeg-<version>` release is public: a server without FFmpeg downloads its build from there.

## Each release

1. On `main`, set the version in `apps/desktop/src-tauri/tauri.conf.json`,
   `apps/desktop/src-tauri/Cargo.toml`, `apps/server-app/src-tauri/tauri.conf.json`,
   `apps/server-app/src-tauri/Cargo.toml` and the root `Cargo.toml` (`0.2.0`), then run
   `pnpm --filter @lithium/api-client generate` (the API description carries the version; CI checks it). Commit.
2. Deploy: force-push `main` into `env/production`: `git push --force origin main:env/production`.
   That's the only way to deploy: `env/production` is always a copy of `main`, never committed on.
3. **lithium-production** runs: tests → builds → release "Lithium 0.2.0" published (with
   `latest.json`, the desktop app's update feed, and `server-app.json`, the Lithium Server app's,
   written by `scripts/updater-json.mjs` from the bundles' signatures) → website deployed with
   links to it. Installed desktop apps see the update at their next start and offer to install
   it; Lithium Server apps install it on their own when nobody is watching.

A push to `env/production` without a new version (the website changed, say) runs the tests and
deploys the website; the apps aren't rebuilt. A version whose builds failed stays a draft: fix,
push again, and its draft is rebuilt.

## Locally

- `scripts/ffmpeg/build.sh`: builds FFmpeg for this machine (about 3 minutes on an M-series Mac).
- `scripts/ffmpeg/fetch.sh [triple]`: fetches the pinned build from the release instead.
- `scripts/desktop-sidecar.sh [desktop|server-app]`: builds the server for the app, and FFmpeg when it's missing.
- `pnpm build:server-app`: the Lithium Server app, unsigned. `scripts/server-app-icons.sh` redraws its icons.
- `pnpm --filter desktop exec tauri build --bundles app`: the Mac app, unsigned.
