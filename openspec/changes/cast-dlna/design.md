# Design

## Context
See proposal.md for why. What exists after `cast-lithium` and `cast-airplay-chromecast` (paths under `crates/lithium-server/src`):

- **`api/cast.rs`:**
  - `Receivers` holds the live Lithium screens (by device session id, positive `i64`) and the grants.
  - `play` checks the caller and the item, picks the file, creates a grant and publishes `cast.play`.
  - `report_state` saves progress for the caster through `record_progress` and relays `cast.state`.
  - `control` relays `cast.control` to the receiver.
- **`api/stream.rs`:**
  - `start_file(state, &CurrentUser, file, request)` decides and starts a session.
  - `session_response` builds its URLs, absolute on the LAN when `lan` is set (from `cast-airplay-chromecast`).
  - `GET /cast/lan` gives the base.
- **`playback/`:** `hls_args` builds FFmpeg's HLS command; `Transcoder` runs sessions with an idle timeout of 60 s.
- **Already dependencies:** `reqwest`, `quick-xml` and `tokio` UDP. **`config.discovery`** turns mDNS on or off.

## Goals / Non-Goals
**Goals:**
- A DLNA TV is "just another receiver": same list, same play and control endpoints, same `cast.state` to the caster's bar.
- No new crate, and nothing sent on the network when discovery is off.

**Non-Goals:** see proposal.md.

## Decisions
1. **Receiver ids.**
   - DLNA renderers get negative ids from an in-memory table keyed by the device's UDN (stable while the server runs). Device sessions are positive, so ids never collide and the API stays `i64`.
   - `Receivers::snapshot` and `cast_on` cover both kinds.
   - Alternative rejected: string ids. That changes the API the web and Apple TV clients just started using.
2. **Discovery** (`cast/dlna.rs`, a task started at boot when `discovery` is on):
   - **Search:** `M-SEARCH` for `urn:schemas-upnp-org:device:MediaRenderer:1` to `239.255.255.250:1900` from a UDP socket, at start and every 5 minutes. A listener on the multicast group handles `NOTIFY ssdp:alive` and `ssdp:byebye`.
   - **Description:** for each new `LOCATION`, `reqwest` fetches the device description. `quick-xml` reads `friendlyName`, `UDN`, and the `controlURL` of AVTransport and RenderingControl (resolved against `URLBase` or `LOCATION`).
   - **Gone:** a renderer missing from two searches in a row, or sending `byebye`, is removed.
3. **Control (SOAP):**
   - One function posts an action: `SOAPACTION: "urn:schemas-upnp-org:service:AVTransport:1#Play"` with a minimal envelope. It returns the body's named fields, or the UPnP error code and description.
   - **Actions used:**
     - `SetAVTransportURI`, with escaped DIDL-Lite metadata: `dc:title`, `upnp:class` `object.item.videoItem`, and a `res` with `protocolInfo`, e.g. `http-get:*:video/mp2t:DLNA.ORG_OP=00;DLNA.ORG_FLAGS=01700000000000000000000000000000`;
     - `Play`, `Pause`, `Stop`, and `Seek` (`REL_TIME`, direct play only);
     - `GetPositionInfo` and `GetTransportInfo`;
     - `SetVolume` (0–100, through RenderingControl).
4. **Playing** (`play` for a negative id):
   - Opens a session for the caster with `start_file`, a `DLNA_TV` capability profile, `lan: true`, `progressive: true`, the start position and tracks.
   - Then `SetAVTransportURI` and `Play`. The cast (caster session, user, item, file, session id, choices) is kept in `Receivers` as for grants.
   - A **poller** task per cast polls `GetPositionInfo` and `GetTransportInfo` every second. Each poll:
     - builds a `CastState`;
     - saves progress through `record_progress` every 10 s and on a pause or stop transition;
     - publishes `cast.state` to the caster's session;
     - keeps the playback session alive (the poll counts as access).
   - The cast ends when the TV reports `STOPPED` after playing, when 3 polls fail in a row, on `stop`, or when the item reaches its end. It then sends a final `cast.state` with `stopped`.
5. **Control** (`control` for a negative id; caster-only check unchanged):
   - `play`, `pause` and `volume` map to SOAP actions.
   - `seek`: SOAP `Seek` for direct play. For a conversion, a new session at the position with the same choices, then `SetAVTransportURI` and `Play`.
   - `audio` and `subtitle`: a new session with the choice and the subtitles burned in.
   - `stop`: `Stop`, a final progress save, and the session deleted.
6. **Progressive output:**
   - `PlaybackRequest.progressive`. For `remux` and `transcode`, FFmpeg writes `-f mpegts pipe:1` instead of HLS. Video is copied when the profile allows it, audio is converted to AAC or AC-3, and `-ss` comes before the input.
   - The route `GET /playback/{session}/stream.ts` streams the child's stdout with `Body::from_stream`, sets the DLNA headers, and marks the session accessed while it streams.
   - One reader at a time: a second request restarts the stream from the session's start. TVs often reconnect once after probing.
   - The decision code gains no new method. Only the output differs.
7. **The `DLNA_TV` profile** (in `packages/core` for clients, mirrored as a server constant used by `play`):
   - containers mp4 and mpegts (no HLS);
   - H.264 up to 1080p, plus HEVC and 2160p only when the renderer's `GetProtocolInfo` sink lists them;
   - AAC, AC-3 and MP3, 6 channels.
   - `GetProtocolInfo` is read once per renderer at discovery.

## Risks / Trade-offs
- **TV quirks.** Renderers differ in the DIDL and `protocolInfo` they accept, and some need `DLNA.ORG_PN` profiles. Mitigation: the conservative profile, `DLNA.ORG_OP=00` with streaming flags, and the TV's own `GetProtocolInfo`. A refusal surfaces in the bar, not silently. A quirks list is a non-goal until real failures show up.
- **Seeking in conversions restarts them:** the picture comes back after a few seconds. Accepted. It matches how the web player seeks past what's ready.
- **Multicast on the server's host:** Docker without host networking won't see SSDP. Mitigation: documented, and the list simply has no DLNA devices.
- **A poller per cast** sends one HTTP request per second to the TV, which is negligible. Pollers stop with the cast.
- **Security:** the server only talks to `LOCATION` URLs on private addresses (RFC 1918, link-local). Others are ignored, so a forged SSDP reply can't make the server fetch arbitrary URLs.

## Migration Plan
No database change. Discovery follows the existing `discovery` setting (on by default).
