# Design

## Decisions

### 1. Desktop in Rust
`mdns-sd` (pure Rust, its own thread) does announcing and browsing; `tiny_http` (small, synchronous) runs the LAN listener on a free port in a thread. State, shared with Tauri commands:
- the current offer (device name, server names), set by the web UI with `nearby_set_offer`;
- pending incoming requests;
- found apps and servers.

`POST /request` blocks its HTTP thread (at most 2 minutes) until the UI answers through `nearby_answer`. An incoming request is announced to the UI with the `nearby-request` event.

### 2. Tokens are minted by the UI
The UI holds the servers and tokens, so it mints device tokens (as "Link a device" does) and gives the bundle to `nearby_answer`. Rust never stores tokens; it passes the bundle to that one HTTP response.

### 3. The code
The requester picks the 4 digits and sends them with the request; both screens show them. The code only lets the person check that the request on screen is the one from the device in front of them. Acceptance is what authorizes, which is why a short code is enough.

### 4. Android
`NsdManager` registers and discovers services. A `ServerSocket` thread handles the two routes, a request waiting on a latch. A Capacitor plugin (`Nearby`) mirrors the desktop commands and events.

### 5. One interface in the web UI
`lib/nearby.ts` picks the backend (Tauri or Capacitor) or reports "not available" (browsers, web TVs). An app-wide `NearbyPrompt` (in the layouts) shows incoming requests. The connect page and Settings → Servers show the found apps and servers.

## Risks / Trade-offs
- **Multicast:** some routers (guest networks, client isolation) block it. Then nothing is found, and link codes remain the fallback.
- **Emulators:** the Android emulator doesn't see the host's multicast, so the Android path is checked by building, and on a device when one is available.
