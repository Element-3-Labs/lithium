# Directories

Each is submitted by a person, after checking its current rules (they change).

## AlternativeTo

Add Lithium as an alternative to Plex, Jellyfin, Emby, Sonarr and Radarr. Category: Video &
Movies. License: Free, Open Source. Platforms: Mac, Linux, Self-Hosted, Web (add others as they ship).
Description: the first paragraph of the README.

## selfh.st

Its apps directory lists self-hosted software; submit through the site. Same description, with
the Docker image and the install guide's link.

## awesome-selfhosted (not before April 2027)

It asks for a first release more than 4 months old (Lithium 0.1.0 was on 2026-12-05, so from
2027-04-06), tagged releases, working install docs and a free license. **The owner submits it**: the
list bans machine/LLM-made contributions, and its checklist asks the person to confirm they did it.
Lithium isn't listed and has no pull request there yet (checked 2026-12-21).

Steps: create `software/lithium.yml` in `awesome-selfhosted/awesome-selfhosted-data` with the entry
below, commit "add Lithium" on a new branch, open the pull request and tick its checklist. Merged at
least a week after approval. The single-page list shows an entry under its first tag only.

```yaml
name: "Lithium"
website_url: "https://lithium.stream"
source_code_url: "https://github.com/Element-3-Labs/lithium"
description: "Media server for movies, shows and music, with monitoring of new releases, a built-in download engine and apps for TVs, desktops and phones (alternative to Plex, Jellyfin)."
licenses:
  - Apache-2.0
platforms:
  - Rust
  - Docker
tags:
  - Media Streaming - Multimedia Streaming
  - Media Streaming - Video Streaming
  - Media Streaming - Audio Streaming
```
