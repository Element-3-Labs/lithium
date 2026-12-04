# Tasks

## 1. Native store and local media server (Tauri, Rust)
- [x] 1.1 `offline` module: folder, name checks, `offline_put` (resume, progress, cancel), `offline_bytes`, `offline_remove`, `offline_usage`, `offline_base`; unit tests (names, resume against a stub)
- [x] 1.2 Local media server on 127.0.0.1 with the launch secret, Range and media type; tests (206, 403, `..`)
- [x] 1.3 Register the commands; the capability names only them

## 2. Web
- [x] 2.1 `NativeStore`, chosen in the Tauri app; the old OPFS folder cleared once
- [x] 2.2 Kept titles always play from the device (no source rule)
- [x] 2.3 Player: the source choice, and the switch to the device copy on connection loss (offline event, network error, stall while unreachable)

## 3. Server
- [x] 3.1 Music kept as the original file in any format; test; the local server types files by their first bytes
- [ ] 3.2 Manual: hi-res FLAC, FLAC with a cover, ALAC, MP3 from the local server in the desktop app

## 4. Phones
- [ ] 4.1 Tauri iOS and Android projects: background audio, local networking to 127.0.0.1; desktop-only commands (server, voice, media keys) left out on mobile
- [ ] 4.2 PRD: phones run the Tauri app

## 5. Checks
- [ ] 5.1 Manual: desktop with Wi-Fi off (music and a movie), a switch mid-play; then in the iOS simulator and an Android emulator
