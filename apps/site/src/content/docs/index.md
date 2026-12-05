---
title: Overview
description: "How Lithium is put together, what runs where, and where to start reading."
group: Get started
order: 1
---

Lithium is two things: a **server** that holds your media, and **apps** that play it.

## The server

The server is one program, `lithium-server`. It:

- scans your libraries and fetches their artwork and details;
- streams to every app, playing files as they are when it can, and converting them with FFmpeg when it must;
- follows the movies, shows and albums you want, searches the sources you added, and downloads them with its built-in torrent engine;
- serves the web app, so any browser on your network can use Lithium.

Everything it keeps is in one **data folder**: the database, its keys, artwork, and downloaded tools. Back up that folder and you have backed up the server.

## The apps

- **Desktop app** (macOS, Windows, Linux): runs a server of its own in the background, or connects to one you already have.
- **Any browser**: open the server's address (port 8730 by default).
- **TV apps** (Android TV, Google TV, Fire TV, Apple TV, Samsung, LG, Xbox): coming.

Apps find servers on your network by themselves. Away from home they reach yours directly and encrypted, without port forwarding (see [Networking & remote access](/docs/networking/)).

## For developers and agents

Everything the apps do goes through the same **REST API**. You can use it too:

- [REST API](/docs/api/): authentication, errors, paging and live events.
- [API tokens & scopes](/docs/tokens/): give a script or an agent exactly the access it needs.
- [Agents & MCP](/docs/mcp/): connect Claude or another AI agent, and let it drive your open apps.
- [API reference](/docs/api/reference/): every operation, generated from the server itself.
