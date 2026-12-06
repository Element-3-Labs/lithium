# Proposal

## Why
Admins can't see where the server keeps its data, what fills that folder, how the server was started, or which FFmpeg and encoders it uses, without reading logs or knowing the defaults. They also don't know how to put the data elsewhere.

## What Changes
- New admin endpoint `GET /api/v1/stats/server` with:
  - setup: version, system, listen address, config file, data folder and where it was chosen, LAN discovery, log level;
  - storage: the data folder's parts by size, and free space on its disk;
  - conversion: FFmpeg and ffprobe paths and state, hardware acceleration, encoders, conversion limit;
  - addresses: the network address, server ID, remote access.
- An "About this server" section at the bottom of the server Overview shows them, with Copy buttons and how to change the data folder for where it was chosen.
- The desktop app tells its server it started it (`LITHIUM_LAUNCHED_BY=desktop`), so the hint says its data folder can't be moved yet.
- Paths stay out of `/diagnostics` (issue reports).

## Capabilities

### New Capabilities

### Modified Capabilities
- `server-overview`: the Overview page gains an "About this server" section, and a "Most listened" panel (albums; tracks no longer count in "Most watched").

## Impact
`config.rs` (source of the data folder, config file), `AppState.config`, new `api/server_about.rs`, `packages/core` (`dataFolderHint`, `storagePartLabel`), `components/overview/ServerAbout.tsx`, the desktop app's `start_server`, README.
