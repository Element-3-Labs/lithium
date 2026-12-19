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

It asks for a first release at least 4 months old (Lithium's first was in December 2026), working
install docs and a free license. Entries are YAML files in the `awesome-selfhosted-data`
repository; check its CONTRIBUTING for the current format. A draft:

```yaml
name: "Lithium"
website_url: "https://lithium.stream"
source_code_url: "https://github.com/Element-3-Labs/lithium"
description: "Media server for movies, shows and music, with monitoring of new releases, a built-in download engine and apps for every screen."
licenses:
  - Apache-2.0
platforms:
  - Rust
  - Docker
tags:
  - Media Streaming - Video Streaming
  - Media Streaming - Audio Streaming
```
