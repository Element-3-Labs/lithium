# Proposal

## Why
Most smart TVs, game consoles and media boxes have no Lithium app, no AirPlay and no Chromecast, but are DLNA/UPnP media renderers: Samsung, LG, Sony, Philips and Panasonic TVs, Xbox, PlayStation, Kodi, and many AV receivers. With DLNA, "Play on…" reaches them from any Lithium app (web, desktop, Apple TV, Android), because the server drives the TV itself. This is the third casting change, after `cast-lithium` and `cast-airplay-chromecast`. It serves the client-app and LAN goals (PRD §8, G9).

## What Changes
- **Discovery:**
  - The server finds DLNA media renderers on its network (SSDP) and reads each one's name and controls.
  - They join the household's "Play on…" list as kind `dlna`, for local accounts only.
  - It's on by default, and off with the existing `discovery` setting.
- **Playing:**
  - "Play on… <TV>" works as for Lithium screens: the server opens a session for the caster, with a conservative TV profile, and tells the TV to play it.
  - The server sends play, pause, seek, volume and stop, and reads the position every second while playing.
  - Progress is saved for the caster, and the state reaches the caster's remote bar as for Lithium screens.
- **A stream TVs can play:**
  - Direct play when the TV's profile allows it.
  - Otherwise a new **progressive MPEG-TS** output, one continuous stream, because most TVs don't play HLS.
  - Seeking in a conversion restarts it at the new position. Chosen subtitles are burned into the picture.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `casting` (from `cast-lithium`): DLNA renderers as receivers, played and controlled by the server.
- `streaming`: a progressive MPEG-TS output for sessions that can't use HLS.

## Non-goals
- Being a DLNA media *server* (TVs browsing Lithium's libraries from their own menus). That's a different feature.
- Per-model TV profiles or quirks lists beyond one conservative default and the formats the TV declares.
- Subtitle switching on the TV: they're burned in, so changing them restarts the stream.
- Discovery across subnets or VLANs; SSDP multicast stays on the server's own network.
- Roku, Miracast and screen mirroring.

## Impact
- **Server:**
  - A new `cast/dlna.rs`: SSDP search, device descriptions, AVTransport and RenderingControl SOAP calls, and the position poller.
  - `api/cast.rs`: DLNA receivers in the list, and play/control/stop routed to them.
  - `playback/`: the progressive TS output and the `…/stream.ts` route.
  - It uses `reqwest` and `quick-xml`, already dependencies. No new crate.
- **Web:** an icon and label for `dlna` receivers. The remote bar hides the audio and subtitle menus that DLNA can't switch live (or restarts for them).
- **Tests:** integration tests against a fake renderer: an SSDP responder, a description document and SOAP endpoints. They cover discovery, play/pause/seek/stop, volume, progress for the caster, and the TS stream. Plus a manual check on a real TV.
