# Proposal

## Why

Link codes (`link-devices`) work on every device, but the person still has to open a menu and type a code and an address on a remote. At home, the native apps can find each other on the network. A TV app could simply offer "Edgar's MacBook has Claudy and Home: add them?", and find Lithium servers on the network without typing addresses. (PRD G7, `lan-discovery`.)

## What Changes

- **Advertising.** The desktop and Android apps announce themselves on the local network (`_lithium-app._tcp`, mDNS) with their device name and the names of their servers, and answer two LAN requests:
  - `GET /offer`: the device name and server names, never tokens;
  - `POST /request`: asks for the servers, with a 4-digit code.
- **Asking.** A device asking for servers shows the 4-digit code. The other device shows "Living room TV wants your servers: code 4821" and sends nothing until the person accepts there. On acceptance it mints a device token on each server (`POST /me/devices`) and answers only that request.
- **Finding.** The connect page and Settings → Servers list nearby apps and **servers found on the network** (`_lithium._tcp`). A found server is added with one press, then its sign-in.
- **Where it runs.** Desktop (Rust, inside the Tauri shell) and Android (Java, inside the Capacitor shell). Browsers, Samsung, LG, Xbox and Apple TV keep the link code.

## Non-goals

- Nearby on Apple TV and Xbox (follow-up), and in browsers (they can't use mDNS or listen).
- Sending servers to a device that didn't ask: requests always start on the receiving device.

## Capabilities

### New Capabilities
- `nearby-devices`: apps find each other and hand servers over on the local network.

### Modified Capabilities
- `lan-discovery`: apps also browse for servers, and advertise themselves.

## Impact

- **Desktop:** `apps/desktop/src-tauri/src/nearby.rs` (mDNS through `mdns-sd`, LAN HTTP through `tiny_http`), commands `nearby_state`, `nearby_request`, `nearby_answer`, `nearby_set_offer`, and the `nearby-request` event; capability permissions.
- **Android:** `NearbyPlugin.java` (`NsdManager`, a minimal HTTP listener).
- **Web UI:** `lib/nearby.ts` (one interface over both apps), a nearby list on the connect page and in Settings → Servers, and an app-wide prompt for incoming requests. Bundle minting is shared with "Link a device" (`lib/link.ts`).
- **Security:** names only are visible on the network. Tokens leave a device only after the person accepts a request whose code matches on both screens, and only to that requester. On a home network the bundle travels over plain HTTP, the same exposure as signing in over HTTP.
