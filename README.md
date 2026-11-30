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
- Project status: `openspec list`

## Requirements
Rust (stable), Node ≥ 22, pnpm 10, FFmpeg.

## License
[AGPL-3.0-or-later](LICENSE)
