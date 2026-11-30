# Tasks

## 1. Desktop

- [x] 1.1 `nearby.rs`: advertise/browse (`mdns-sd`), LAN listener (`tiny_http`) with `GET /offer` and `POST /request`, Tauri commands and the `nearby-request` event, capability permissions. Verify: a Rust test runs two instances in one process: one finds the other, a request gets the bundle once accepted, and is declined when refused.

## 2. Android

- [x] 2.1 `NearbyPlugin.java` with the same behaviour (NsdManager, ServerSocket). Verify: `./gradlew assembleDebug`.

## 3. Web UI

- [x] 3.1 `lib/link.ts` (shared minting), `lib/nearby.ts`, `NearbyPrompt`, and nearby lists on the connect page and in Settings → Servers. Verify: typecheck and tests; manual check in the desktop app.
