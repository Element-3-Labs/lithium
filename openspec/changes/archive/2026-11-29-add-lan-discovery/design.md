# Design: add-lan-discovery

## Decisions

- **mdns-sd** (pure Rust, no Avahi/Bonjour dependency, runs its own thread). One `ServiceDaemon`, one `ServiceInfo` with `enable_addr_auto()` so every interface address is announced and kept current.
- **Names:** instance `"<server name> (<first 8 of id>)"` avoids collisions between two servers with the same hostname; host name `lithium-<first 8 of id>.local.` so we never claim the machine's own host name. Clients identify servers by the `id` TXT record, not by name.
- **Lifecycle:** started in `run_until` after binding (the real port is known), stopped after the HTTP server drains: `unregister` then `shutdown`, waited with a 1 s timeout.
- **Testing:** an integration test advertises a test identity and browses for it with a second daemon in-process. Multicast can be unavailable in sandboxes; the test then skips with a note instead of failing (the advertisement is best effort by design).
