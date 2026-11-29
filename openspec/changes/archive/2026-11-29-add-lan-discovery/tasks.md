# Tasks

## 1. Discovery

- [x] 1.1 Add `discovery` config (file/env/flag, default on) with tests; verify `cargo test config`
- [x] 1.2 Implement `discovery.rs` (advertise with TXT records, withdraw) and start/stop it in `run_until`; verify the browse integration test finds the server with the right TXT records
- [x] 1.3 Document discovery in the server README; verify with `dns-sd -B _lithium._tcp` (macOS) against the running binary
