# Proposal

## Why
Offline copies are kept in the web view's private storage (OPFS) and played from `blob:` URLs.
- **Some copies won't play.** The desktop app's web view (WKWebView) refuses some of them, a 24-bit/96 kHz FLAC for one, even though it plays the same file from the server.
- **Space is short.** OPFS gets whatever the web view grants, too little for movies.
- **No switching mid-play.** A person who starts from the server and loses the connection (a tunnel) loses playback, even with the title on the device.
- **Phones matter most** for offline, and there's no phone app yet.

## What Changes
- **A native offline store** in the Tauri app: plain files in the app's data folder, limited only by free disk space, downloaded by the app (resumed after interruptions).
- **A small local media server** in the app serves those files on `127.0.0.1`, with byte ranges and a per-launch secret. Players read local copies the way they read the Lithium server.
- **Kept titles always play from the device**, through the local media server, online or not.
- **Music is kept as its original file** in any format (FLAC, MP3, AAC, ALAC, Ogg, WAV…), never converted.
- **A seamless switch:** playing from the server, losing the connection moves playback to the device copy at the same position, without stopping.
- **Phones run the same Tauri app** (iOS and Android), with the same offline store and switch. This replaces the planned React Native phone app.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `offline`: storage on the device, the local media server, choosing the source, the switch on connection loss, phone apps. It adds to the `offline` change, and replaces that change's tasks 3.1 (Tauri store) and 4.1 (Android plugin) for phones.

## Non-goals
- Background downloads while the app is closed (iOS background `URLSession`, Android `WorkManager`): later.
- Native stores for the TV shells (Capacitor Android TV, Tizen, webOS, Xbox) and Apple TV: they keep OPFS for now.
- Switching back to the server mid-play once the connection returns.
