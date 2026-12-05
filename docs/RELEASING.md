# Releasing Lithium

Two GitHub Actions workflows build everything; the maintainer only bumps versions, tags, and
publishes the draft.

| Workflow | Runs | Makes |
|---|---|---|
| **lithium-ffmpeg** (`.github/workflows/lithium-ffmpeg.yml`) | By hand, once per FFmpeg version | Release `ffmpeg-<version>`: Lithium's LGPL `ffmpeg` and `ffprobe` for every platform, their licenses, `SHA256SUMS` |
| **lithium-release** (`.github/workflows/lithium-release.yml`) | On a `v*` tag | A draft release: the app for macOS (Apple silicon, Intel), Windows and Linux, its update manifest, and server archives |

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
3. Copy the `SHA256SUMS` its summary shows into `crates/lithium-server/ffmpeg.sha256` (keep the
   comment lines) and commit. Release builds refuse any FFmpeg file not pinned there, and so does
   the server.

The repository is private: the server's own download of FFmpeg (for a server without one) works
once the `ffmpeg-<version>` release is public.

## Each release

1. Set the version in `apps/desktop/src-tauri/tauri.conf.json` and `apps/desktop/src-tauri/Cargo.toml`
   (`0.2.0`), and in the root `Cargo.toml` for the server. Commit.
2. Tag and push: `git tag v0.2.0 && git push origin v0.2.0`.
3. Wait for **lithium-release**: a draft "Lithium 0.2.0" fills with the installers, `latest.json` and the
   server archives.
4. Try the installers, write the notes, and **Publish** the draft. Installed apps see the update at
   their next start (they read `releases/latest/download/latest.json`) and offer to install it.

## Locally

- `scripts/ffmpeg/build.sh`: builds FFmpeg for this machine (about 3 minutes on an M-series Mac).
- `scripts/ffmpeg/fetch.sh [triple]`: fetches the pinned build from the release instead.
- `scripts/desktop-sidecar.sh`: builds the server for the app, and FFmpeg when it's missing.
- `pnpm --filter desktop exec tauri build --bundles app`: the Mac app, unsigned.
