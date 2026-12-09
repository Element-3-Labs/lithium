## 1. Desktop

- [x] 1.1 `discord.rs`: the activity from an update (pure, unit-tested), IPC off the main thread, lazy connect, quiet retry, cleared on exit
- [x] 1.2 Commands `discord_available`, `discord_update`, `discord_clear`; the id from `LITHIUM_DISCORD_APP_ID` at build time
- [x] 1.3 Release workflow passes `vars.LITHIUM_DISCORD_APP_ID`; `docs/RELEASING.md` documents it

## 2. Web

- [x] 2.1 `lib/discordPresence.ts`: the update from what plays (vitest), the setting, the feeder installed with the tray's
- [x] 2.2 Settings → Playback: "Show what I listen to on Discord", desktop only, when available

## 3. Checks

- [x] 3.1 e2e `discord-presence.mjs` (not in a browser; with the desktop bridge stubbed: shown, off by default, sends and clears)
- [x] 3.2 Pre-commit checks
