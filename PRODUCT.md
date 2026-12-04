# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

One Lithium design language on every screen. The client app runs on Apple TV, Android TV, macOS, Windows and Linux (React Native, plus react-native-web in Tauri). It keeps each platform's input conventions (D-pad focus, Siri Remote, mouse and keyboard) but does not adopt native OS styling. The server web UI is a web app (Nuxt) that must also work on a TV.

## Users

Lithium serves two owners equally:
- **The non-technical owner** wants Plex-level ease: install, point at a folder or name something to watch, and it works. All default flows are designed for this person.
- **The self-hoster** today runs Plex or Jellyfin plus Sonarr/Radarr/Lidarr, an indexer proxy and a torrent client. They want the same power in one place, with less plumbing. Every expert capability stays available behind the **Advanced** toggle.

Two other audiences use the client app but never administer anything:
- **Household members** watch and listen on a TV or laptop. They want instant playback, resume, and their own watch history.
- **Invited friends** stream libraries an owner has shared with them, remotely.

## Product Purpose

Lithium is one self-hosted platform that finds, fetches, organizes and streams your media, with one app on every screen. It replaces a media server, the *arr apps, an indexer proxy and a torrent client.

Success means:
- first run to first playback in under 5 minutes, with no port forwarding;
- zero external services needed for the add → download → organize → stream flow;
- a friend streaming a shared library within 2 minutes of an invite.

Full requirements: [docs/PRD.md](docs/PRD.md).

## Positioning

Lithium is the only product where library, acquisition, downloading and streaming are one system with one user model. It also has:
- peer-to-peer remote access (iroh), with no central account service and no router setup;
- a content-neutral core: content sources (trackers, indexers, debrid) are user-installed addons and never part of Lithium itself.

## Operating Context

- **Server web UI (Operate):** configure libraries, sources, users, sharing, profiles, downloads and addons. It is used from a desktop browser, inside the desktop and Android TV apps (embedded web view), and from a TV with a remote. On Apple TV, which has no web view, the user scans a QR code to open the web UI on another device.
- **Client app (Experience):** lean-back browsing and playback on a TV from about 3 meters away, plus desktop use with mouse and keyboard. Media artwork carries the experience.
- First run asks one question: run a server on this device (desktop only), or connect to one found on the LAN or through an invite.

## Capabilities and Constraints

- **Server:** Rust, single binary, SQLite. It serves the web UI and the API (`/api/v1`, OpenAPI, WebSocket events).
- **Simple by default:** every setting has a working default. Expert options sit behind a per-user **Advanced** toggle.
- **TV-usable:** every screen works with a D-pad alone, with focus always visible and no hover-only actions.
- **Content-neutral core:** Lithium bundles no tracker, indexer or debrid definitions and no content catalogs.
- **No central Lithium service** for accounts, discovery or relaying.
- **Terminology:** *library* (Movies, TV Shows, Music, Other videos); *source* (a place media is read from or written to); *profile* (quality and language rules); *monitor* (track an item, optionally downloading it); *addon* (an external content source or extension); *Advanced* (the expert-settings toggle).
- **Undecided:** voice and tone guidelines; logo and visual identity; metadata provider mix beyond TMDB/MusicBrainz (see PRD FR-10).

## Brand Commitments

- Name: **Lithium**. Components are named `lithium-server`, the server web UI and the Lithium apps.
- License: FSL-1.1-ALv2 (source-available, no competing commercial use; each release becomes Apache-2.0 after two years). Self-hosted. The name and logo are trademarks ([TRADEMARKS.md](TRADEMARKS.md)).
- **Familiar over distinctive (standing preference, 2026-11-29):** Lithium's surfaces follow the media-server category standard (dark, artwork-forward admin and browsing) executed at full craft, rather than a distinctive visual world. Quality bar: the Plex web app, and the Plex Apple TV app for browsing and 10-foot screens (backdrop of the focused item behind poster rows, large focus lift, minimal chrome). Applies to the server web UI and, later, the TV and desktop apps.
- No logo or voice guide exists yet.

## Evidence on Hand

None yet: there are no users, screenshots, testimonials, benchmarks or press. Future work must not invent customer quotes, user counts, performance claims or comparisons that have not been measured. The only measurable targets are the goals in [docs/PRD.md §3](docs/PRD.md#3-goals-and-success-metrics), and they are targets, not results.

## Product Principles

1. **Simple first, power behind Advanced.** A default must work for the non-technical owner. Power is never removed, only tucked away.
2. **One system, not glued tools.** No API keys between components, no duplicate settings, and one user model everywhere.
3. **Works from the couch.** Every surface can be operated with a remote, at TV distance.
4. **Your server, your network.** No account service and no phoning home. Remote access is peer to peer.
5. **Neutral core.** Lithium ships tools, not content sources.

## Accessibility & Inclusion

- WCAG 2.2 AA for the web UI and the desktop app. Fully operable with keyboard or D-pad alone, and focus is always visible.
- Readable at 10-foot distance on TV (body text about 24px or larger at 1080p).
- Respect `prefers-reduced-motion` and the system color scheme. Subtitle styling is user-adjustable in the player.
