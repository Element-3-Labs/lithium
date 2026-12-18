---
title: Overview
description: "How Lithium is put together, what runs where, and where to start reading."
group: Get started
order: 1
builtOn: [rust, sqlite, ffmpeg, librqbit, iroh, react, tauri]
---

Lithium is two things: a **server** that holds your media, and **apps** that play it.

## The server

The server is one program, `lithium-server`. It:

- scans your libraries and fetches their artwork and details;
- streams to every app, playing files as they are when it can, and converting them with [FFmpeg](https://ffmpeg.org/) when it must;
- follows the movies, shows and albums you want, searches the sources you added, and downloads them with its built-in torrent engine, [librqbit](https://github.com/ikatson/rqbit);
- serves the web app, so any browser on your network can use Lithium.

Everything it keeps is in one **data folder**: the database ([SQLite](https://sqlite.org/)), its keys, artwork, and downloaded tools. Back up that folder and you have backed up the server.

## The apps

- **Desktop app** (macOS, Windows, Linux): runs a server of its own in the background, or connects to one you already have.
- **Any browser**: open the server's address (port 8730 by default).
- **TV apps** (Android TV, Google TV, Fire TV, Apple TV, Samsung, LG, Xbox): coming.

Apps find servers on your network by themselves. Away from home, they connect by an address that works from where you are. Reaching your server through remote access, without port forwarding, is coming to the apps; until then, use a VPN or your own domain behind a reverse proxy (see [Networking & remote access](/docs/networking/#behind-a-reverse-proxy)). On a phone, open the server in the browser: see [Lithium on your phone](/docs/phone/).

## Understand Lithium

Plain-language guides to the ideas behind the apps:

- **The big picture**: [how it fits together](/docs/how-it-fits/), [profiles and users](/docs/profiles/), [several servers](/docs/friends-servers/), [using it away from home](/docs/away-from-home/), [notifications](/docs/notifications/).
- **Watching**: [offline](/docs/offline/), [playing as is or converting](/docs/playback/), [casting and remote control](/docs/casting/), [streaming libraries](/docs/streaming-libraries/), [listening to music](/docs/music/), [music apps](/docs/music-apps/), [listening history](/docs/listening-history/), [radio](/docs/radio/).
- **Getting new media**: [wanted and monitoring](/docs/wanted/), [quality profiles and release rules](/docs/quality/), [indexers and sites](/docs/indexers/), [downloads and seeding](/docs/downloads/).
- **Looking after the library**: [matches and AI matches](/docs/matches/), [requests](/docs/requests/), [network shares](/docs/network-shares/), [connections: Plex, Jellyfin, Navidrome and the *arr apps](/docs/connections/).

## For developers and agents

Everything the apps do goes through the same **REST API**. You can use it too:

- [REST API](/docs/api/): authentication, errors, paging and live events, then every endpoint by feature, generated from the server itself.
- [API tokens & scopes](/docs/tokens/): give a script or an agent exactly the access it needs.
- [Agents & MCP](/docs/mcp/): connect Claude Code, Codex, Claude, Cursor or VS Code with your server's address and a browser sign-in, and let it drive your open apps.
- [Home Assistant](/docs/home-assistant/): your open apps and speakers as media players, with your music to play from Home Assistant.
