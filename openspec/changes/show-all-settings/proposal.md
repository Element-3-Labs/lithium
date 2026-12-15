## Why
The "Advanced settings" switch hid paths, ids and expert options until a person found it. People missed settings they needed (the relay, the public name's place, folder paths). Everything now shows, and remote access keeps all its parts in one card.

## What Changes
- **BREAKING (UI):** the "Advanced settings" switch is gone from Settings, server settings, the command palette and the Apple TV. Everything it revealed always shows: folder paths, provider ids, manual matching, expert fields (ntfy server, indexer options, backup paths, metadata language, file names…), the title's Details, "Keep finished titles in Later".
- The server keeps the stored `advanced` preference so older apps keep working; no app reads it.
- Server settings: the **Public name** moves into the **Remote access** card, with the relay. Its text says what it does: the name only helps find the server; connections still go through iroh, directly or by a relay (n0's or your own).
- Docs, website, AGENTS.md, PRODUCT.md and DESIGN.md drop "turn on Advanced".

## Impact
Web: settings layouts, command palette, every page that read the preference. Apple TV: settings, title Details, channels. Core: channel fields lose their `advanced` flag. e2e: `server-settings.mjs`, `smoke.mjs`, `appletv.mjs`, `agents.mjs`.
