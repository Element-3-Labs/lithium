# Design

## Context
See proposal.md for why. What exists after `cast-lithium`:

- **Web:**
  - `lib/cast.ts` holds `casting` (the outgoing cast: server, receiver, item, last state, last heard) and `castTo`, `control` and `stopCasting`, all for Lithium screens.
  - `CastButton` lists `GET /cast/receivers`. `CastBar` reads `casting` and sends `control(...)`.
- **Server:**
  - Session URLs are relative (`/api/v1/playback/{id}/file` or `…/index.m3u8`) and authorize by the session id alone.
  - CORS allows any origin for GET with `Range` (`lib.rs` `cors()`), so a Chromecast can fetch HLS and WebVTT from the server.
  - Conversions write fMP4 HLS (`playback/command.rs`).
  - The server doesn't know or expose a LAN address: mDNS advertises `_lithium._tcp` with `enable_addr_auto`.
- **Capability profiles** live in `packages/core/src/playback.ts`. `APPLE` already describes Apple's player (mp4 and HLS, H.264/HEVC, AAC/AC-3/E-AC-3/ALAC).
- **Android app:**
  - Capacitor plugins are in `apps/android/.../computer/lithium/tv/` (`NativePlayerPlugin`, `NearbyPlugin`).
  - The web side reaches them through `registerPlugin` (`lib/nativePlayer.ts`).

## Goals / Non-Goals
**Goals:**
- Each target plugs into the existing picker and remote bar through one small interface.
- Nothing is loaded or offered on platforms that can't use it.
- Progress is saved for the person casting.

**Non-Goals:** see proposal.md.

## Decisions
1. **A driver per target kind.**
   - The `casting` store gains `kind: 'lithium' | 'airplay' | 'googlecast' | 'remote'`. The store holds the active driver: `{ play, pause, seek, volume, audio?, subtitle?, stop }`, plus a `state` callback into the store.
   - `control(...)` dispatches to the driver. The Lithium driver is today's HTTP calls.
   - `CastBar` keeps reading `casting.state` (position, duration, paused, volume, tracks). It shows only the controls the driver has: for example, AirPlay offers no tracks from the bar.
   - Alternative rejected: separate bars per protocol. That duplicates the D-pad and layout work.
2. **Progress for device casts is saved by the sender.**
   - The sender calls `PUT /items/{id}/progress` from the driver's state, every 10 s and on pause or stop, as the local player does. There's no grant: the device plays a session the sender opened, so the sender is the user.
   - If the sender closes, progress stops being saved. That's accepted; Google's receiver keeps playing.
3. **The LAN address: `GET /cast/lan`.**
   - The server picks its outbound private IPv4 with the UDP-connect trick (std only, no packet sent), and also keeps the request's own `Host` when it is a private address and port.
   - It returns `http://ip:port`, or `null` when the address isn't private (RFC 1918 or link-local).
   - Alternative rejected: an interface-listing crate. Not needed for one address.
4. **Sessions with LAN URLs.**
   - `PlaybackRequest` gains `lan: bool`. When it's set, `session_response` prefixes the session URL and the subtitle URLs with the LAN base.
   - The web app could prefix them itself; doing it on the server keeps one place that knows the base. The Android plugin also gets the URLs ready to use.
5. **AirPlay** (WebKit only):
   - **Detection:** `window.WebKitPlaybackTargetAvailabilityEvent` exists. The entry shows once a hidden `<video>` reports `webkitplaybacktargetavailabilitychanged` as `available`.
   - **Playing:** "Play on… AirPlay" opens a session with `APPLE` capabilities and `lan: true`, sets it on a hidden, muted-until-routed `<video x-webkit-airplay="allow">`, and calls `webkitShowPlaybackTargetPicker()`.
   - **Routing:** `webkitcurrentplaybacktargetiswirelesschanged` with `webkitCurrentPlaybackTargetIsWireless` tells the driver that playback moved; the driver then plays.
   - **Driver:** the element's own `play`/`pause`/`currentTime`/`volume`. State comes from `timeupdate`. Stop pauses, clears `src` and deletes the session.
   - **Desktop app:** the macOS desktop app runs WKWebView, where the picker needs `allowsAirPlayForMediaPlayback`. Apple's default for it is on (macOS 10.11+), and Tauri doesn't change it, so no setting is needed. Still to check by hand (task 3.1): that `WebKitPlaybackTargetAvailabilityEvent` exists in the app; without it, the entry isn't offered.
   - **Two presses:** Apple's picker and the Remote Playback prompt need the media loaded and a fresh press. The first press opens the session and loads it in a hidden video; a "Choose a device" button then opens the system picker. A prepared session that's never sent is dropped when the dialog closes, or a minute after the picker opens without a choice.
6. **Google Cast in Chrome:**
   - The Web Sender SDK (`https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1`) loads only in Chrome on a computer, and only when a "Play on…" button shows on a server with a LAN address. Its availability event decides whether the button and the entry show, so a home without Cast devices sees nothing new.
   - It is initialized with the Default Media Receiver (`chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID`).
   - **Loading:** a `LoadRequest` with the LAN session URL and content type (`video/mp4` for direct play; `application/x-mpegURL` with `hlsSegmentFormat`/`hlsVideoSegmentFormat` set to fMP4 for conversions). It carries `metadata` (title and absolute LAN poster URL), `currentTime` for direct play, and the WebVTT tracks as `TEXT` tracks.
   - **The session** asks for a `CHROMECAST` profile (new in `packages/core`):
     - mp4 and HLS;
     - H.264 up to 1080p, plus HEVC/VP9 at 4K only when the device's `receiver.capabilities` say so;
     - AAC, MP3, AC-3 and E-AC-3 passed through;
     - 2 channels by default.
   - **Driver:** `RemotePlayerController` for play/pause, seek and volume; `EditTracksInfoRequest` for subtitles. State comes from `RemotePlayer` change events, and the session's end clears `casting`.
   - **Audio tracks:** the receiver doesn't switch muxed audio in fMP4. Changing audio opens a new session at the current position and loads it.
7. **Chrome on Android:** the Remote Playback API (`video.remote.prompt()`) on a hidden `<video>` with the LAN URL. Its driver is the element, like AirPlay. It is used only when `navigator.userAgent` is Android Chrome and the Cast SDK reports no devices: on Android, Chrome routes Cast through this API.
8. **The Android app:**
   - A `CastPlugin` wraps `play-services-cast-framework` with `CastContext` and the Default Media Receiver. Its methods:
     - `available()` and the `availability` event;
     - `pick()`, which shows `MediaRouteChooserDialog`;
     - `load({url, contentType, title, poster, start, subtitles})`;
     - `play`, `pause`, `seek`, `volume`, `subtitle`, `stop`;
     - the `state` and `ended` events.
   - On the web side, `lib/cast.ts` uses it in place of the Web Sender SDK when `shell()?.platform === 'android'`.
   - The TV variants (Android TV, Fire TV) don't offer it: casting from a TV is a non-goal.

## Risks / Trade-offs
- **Real hardware only.** No headless browser can AirPlay or Cast. Verification is unit tests on the drivers' state mapping, plus manual checks on an Apple TV or Mac, a Chromecast, and the Android app.
- **The LAN address can be wrong** on multi-homed servers (Docker bridges, VPNs). The address the request came in on wins when it's private. A wrong pick only means the device can't load, and the bar then shows the device's error.
- **The Cast SDK is Google's external script**, loaded only on demand in Chrome. Its absence (blocked, offline) hides the entry.
- **fMP4 HLS on older Chromecasts:** generation 1 and 2 may refuse fMP4 HLS. The profile then prefers direct play of mp4/H.264/AAC, and the decision converts to it when needed.
- **AirPlay in WKWebView (the macOS desktop app)** may need a native setting. Task 3.1 checks it first, and the app just doesn't offer AirPlay if it can't.

## Migration Plan
No database change. The new request flag and endpoint are additive.
