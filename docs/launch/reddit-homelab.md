# r/homelab

Read the rules; r/homelab cares about the setup more than the product. Lead with how it runs.

**Title**

A one-container media stack: library, monitoring and downloads in one app (Lithium, Apache-2.0)

**Body**

I've been building Lithium, a media server that also does what Sonarr/Radarr/Lidarr, an indexer
proxy and a torrent client do, as one process with one database (SQLite) and one set of users.

How it runs in a homelab:

- One image, `ghcr.io/element-3-labs/lithium`, for amd64, arm64 and armv7, or one Linux archive
  with the server, FFmpeg and the web app. Data in `/data`, media wherever you mount it.
- NVIDIA hardware conversions with the container toolkit; mDNS discovery with host networking.
- Remote access built in (iroh), no port forwarding or reverse proxy required.
- Ready-made setups for Unraid, TrueNAS SCALE and CasaOS: https://lithium.stream/docs/install/#on-a-nas

Code: https://github.com/Element-3-Labs/lithium. Feedback on running it on your hardware is welcome.
