# Lithium

One self-hosted platform that finds, fetches, organizes and streams your media, with one app on every screen.

- **Server** (`crates/lithium-server`, Rust): libraries, monitoring and profiles, embedded torrent engine, transcoding and streaming, peer-to-peer remote access.
- **Web UI** (`apps/server-ui`, Nuxt): server configuration, usable on desktop and TV.
- **Apps** (`apps/client`, React Native + Tauri): Apple TV, Android TV, macOS, Windows, Linux.

Lithium's core is content-neutral: it ships no indexers, trackers or debrid integrations. These are user-installed addons.

## Docs
- [Product requirements](docs/PRD.md)
- [Contributor and agent guide](AGENTS.md)
- Project status: `openspec list`

## Requirements
Rust (stable), Node ≥ 22, pnpm 10, FFmpeg.

## License
[AGPL-3.0-or-later](LICENSE)
