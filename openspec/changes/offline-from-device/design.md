# Design

## Context
The offline feature (change `offline`) keeps copies in OPFS and plays them as `blob:` URLs. In WKWebView this fails for some files the same web view plays over HTTP: AVFoundation reads HTTP with ranges, but not every blob. OPFS quotas are small. The desktop shell is Tauri 2; the Android TV shell is Capacitor; there is no phone app.

## Decisions
- **One shell for desktops and phones: Tauri 2.** It already runs the web UI on macOS, Windows and Linux, and it builds iOS and Android apps around the same UI. The offline code is Rust, written once.
  - *Alternatives:* Capacitor for phones (store and server written again in Swift and Kotlin), or React Native (a second UI).
- **A local HTTP server, not a custom URI scheme or blobs.**
  - *Why it works:* players read HTTP with ranges the way they read the Lithium server, on every platform.
  - *The address:* `127.0.0.1` counts as secure, so it isn't mixed content.
  - *The server:* `tiny_http`, already a dependency (`nearby.rs`), with one thread per request and files streamed from disk.
  - *Security:* a random 32-byte hex secret per launch sits in the path, and the server binds `127.0.0.1` only.
- **Downloads in Rust** with `reqwest` (rustls, streaming).
  - *Resuming:* resumed with `Range`; a server that ignores the range restarts the file.
  - *Progress:* `offline-progress {name, bytes}` events, at most 4 per second.
  - *Cancelling:* `offline_cancel` sets a flag per name.
  - Download URLs carry their own signature, so no credentials pass to Rust.
- **The web side** gets `NativeStore implements OfflineStore`. `sync.ts` and `catalog.ts` don't change. The old OPFS folder is cleared once: its "ready" leaves are re-queued by the completeness check (a ready leaf whose file isn't whole downloads again).
- **Kept titles always play locally.** Tracks skip the server's playback decision: their manifest link is the original file. The local server names a file's type from the page (`?type=`), else from its first bytes.
- **The switch** happens in `MediaPlayer`. It keeps the element, sets `src` to the local URL, seeks to the saved time, and plays again if it was playing. After the switch, the session is local (progress goes through `queueProgress`).

## Risks / Trade-offs
- **A port open on loopback:** any local process could connect, which the per-launch secret covers.
- **Formats a player can't decode** (for example WMA or APE in WebKit) are kept as they are and won't play there.
- **Tauri mobile is younger than Capacitor.** The phone build may need platform tweaks: background audio and cleartext to `127.0.0.1`.
- **Moving the existing copies** downloads them again once.
