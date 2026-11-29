# Proposal: add-lan-discovery

## Why

The apps (M2) must find a Lithium server on the home network without anyone typing an address (PRD **G9**, §9). The standard for this on a LAN is mDNS/DNS-SD, which every target platform can browse (Bonjour on Apple, NSD on Android, Avahi on Linux, built in on Windows 10+).

## What Changes

- The server advertises itself as `_lithium._tcp` on the local network while it runs, with TXT records for its id, name, version and API path, and withdraws the advertisement on shutdown.
- A `discovery` setting (default on) turns it off: file key, `LITHIUM_DISCOVERY`, `--discovery false`.
- Advertising failures (no multicast network, firewall) are logged and never stop the server.

## Non-goals

- Browsing for servers (that is the apps' side, M2), remote discovery (iroh, M5), UDP broadcast fallback.

## Capabilities

### New Capabilities
- `lan-discovery`: mDNS advertisement of the server.

### Modified Capabilities
- `server-runtime`: layered configuration gains the `discovery` setting.

## Impact

- **Code:** `src/discovery.rs`, `src/config.rs`, `src/lib.rs` (start/stop around the server).
- **Dependencies:** mdns-sd.
- **Network:** multicast UDP 5353 on the LAN.
