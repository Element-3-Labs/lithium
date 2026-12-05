# Lithium

One self-hosted platform that finds, fetches, organizes and streams your media, with one app on every screen.

- **Server** (`crates/lithium-server`, Rust): libraries, monitoring and profiles, embedded torrent engine, transcoding and streaming, peer-to-peer remote access.
- **Web UI** (`apps/web`, React): the one UI for browsing, playing and running the server. Served by the server to any browser, and the base of every app below.
- **Apps around the web UI:** desktop (`apps/desktop`, Tauri: macOS, Windows, Linux), Android TV / Google TV / Fire TV (`apps/android`, Capacitor), Samsung (`apps/tizen`), LG (`apps/webos`), Xbox (`apps/xbox`).
- **Apple TV** (`apps/appletv`, React Native): tvOS has no web view, so this app mirrors the web UI's TV mode natively, sharing `packages/core`.

Lithium's core is content-neutral: it ships no indexers, trackers or debrid integrations. These are user-installed addons.

## Docs
- [Product requirements](docs/PRD.md)
- [Contributor and agent guide](AGENTS.md)
- [Releasing](docs/RELEASING.md): the GitHub Actions workflows that build every desktop, and the secrets they need
- Project status: `openspec list`

## Requirements
Rust (stable), Node ≥ 22, pnpm 10. FFmpeg on the PATH while developing (any build).

People never install FFmpeg: the desktop app and server releases ship Lithium's own LGPL build
of `ffmpeg` and `ffprobe` next to the server, and a server that finds none downloads it once
(SHA-256 checked). `scripts/ffmpeg/build.sh` builds it for this machine (the desktop sidecars, its
license notice, and the files releases carry); `scripts/desktop-sidecar.sh` runs it when needed.

## License
Source-available under the [Functional Source License 1.1, Apache 2.0 future license](LICENSE)
(FSL-1.1-ALv2):

- **Allowed:** using Lithium for yourself, your household or your organization; reading,
  changing and sharing the code for any purpose other than a competing product; education,
  research, and services you provide to people who use Lithium.
- **Not allowed:** offering Lithium, or a version of it, in a commercial product or service that
  competes with it.
- **Two years after each release**, that release also becomes available under the Apache
  License 2.0.

Versions released before this change stay under the AGPL-3.0-or-later.

The name and logo aren't covered by the license: see the [trademark policy](TRADEMARKS.md).
Contributions come under the [contribution terms](CONTRIBUTING.md).
