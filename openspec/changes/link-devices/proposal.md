# Proposal

## Why

With several servers on one device (`multi-server-client`), setting up a second device means adding and signing in to every server again, on a TV remote. The person has no Lithium account to sync through, by design: only accounts on the servers they join. A device that already has the servers should be able to hand them over. (PRD G7, G10.)

## What Changes

- **Server API:**
  - `POST /api/v1/me/devices { name }`: a new device session (token) for the signed-in person, for another of their devices. It shows in the device list and can be signed out alone.
  - `PATCH /api/v1/me/device { name }`: the device renames its own session.
  - `POST /api/v1/links { servers }` (signed in): leaves a bundle of servers under a 6-digit code, valid once, for 10 minutes.
  - `POST /api/v1/links/claim { code }` (public, throttled like passwords): returns the bundle once.
- **Web UI:**
  - **Settings → Servers → "Link a device":** pick servers. The UI mints a device token on each, leaves the bundle on one of them, and shows that server's address and the code, with a QR code (`lithium://link/<address>/<code>`).
  - **Connect page → "From another device":** type the code. Browsers served by a server already know that server; apps and other devices type the address shown. Every server in the bundle is added, already signed in, and the device names itself on each.

## Non-goals

- Finding nearby devices automatically (change `nearby-devices`).
- Moving watch history or preferences between devices: they live on the servers already.

## Capabilities

### New Capabilities
- `device-linking`: handing a device's servers to another device with a one-time code.

### Modified Capabilities
<!-- none -->

## Impact

- **Server:** `crates/lithium-server/src/api/links.rs` (new) and its routes; `tests/links.rs`.
- **Web UI:** `pages/settings/servers.tsx` ("Link a device"), `pages/connect.tsx` ("From another device"), `lib/servers.ts`.
- **Security:** device tokens travel in the bundle. Over plain HTTP on a home network this is the same exposure as signing in over HTTP; with HTTPS servers it is encrypted. Codes are single use, expire after 10 minutes, and wrong codes are throttled. Each linked device has its own session, which can be signed out alone.
