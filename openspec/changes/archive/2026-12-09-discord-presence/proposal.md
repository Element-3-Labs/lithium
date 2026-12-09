## Why

People who listen in Lithium's desktop app want their friends on Discord to see what they listen to, the way Spotify shows it. Discord shows it from a local app through Rich Presence.

## What Changes

- The desktop app can show the music playing as the person's Discord status: "Listening to" the song, by its artist, with its album, elapsed and total time, and a "Lithium" button to lithium.stream.
- Settings → Playback gets "Show what I listen to on Discord" (desktop app only, off by default, kept on the device). Videos are never shown; pausing or stopping clears the status, and so does quitting.
- The Discord application id is built in (`LITHIUM_DISCORD_APP_ID`, a public id, from the repository variable of the same name in releases). Without one the setting is hidden and nothing talks to Discord.
- Artwork: Discord only shows images from public https addresses. Lithium has no public, tokenless artwork address (posters need the server's sign-in), so the status shows the `lithium` art asset of the Discord application; the native side takes a cover address for when one exists. Shortcut: a full solution needs the server to issue public artwork links.
- Discord not running: the app fails quietly and tries again on the next update.

## Capabilities

### New Capabilities
- `discord-presence`: the desktop app's Discord "Listening to" status.

### Modified Capabilities

## Impact

- Desktop: `src/discord.rs` (crate `discord-rich-presence` 1.1), commands `discord_available`, `discord_update`, `discord_clear`, cleared on exit.
- Web: `lib/discordPresence.ts` (installed with the tray feeder in `layouts/Default.tsx`), the switch in `pages/settings/playback.tsx`.
- Release: `.github/workflows/lithium-release.yml` passes `vars.LITHIUM_DISCORD_APP_ID`; `docs/RELEASING.md` documents it.
- Tests: vitest `lib/discordPresence.test.ts`, a unit test in `discord.rs`, e2e `discord-presence.mjs`.
