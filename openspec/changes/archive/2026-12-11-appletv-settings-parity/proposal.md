## Why

The Apple TV app's personal settings still leave out much of what the web's TV mode offers (Agents & API, notification channels, settings per server, the crossfade and equalizer choices, the Agents switch, Link a device), and some of what it shows says less than the web or says it differently. The person should find the same settings in the same places on the TV, except server administration.

## What Changes

- Settings frame: with several servers, "Settings for <server>" pills on the per-server pages (Account, Languages, Notifications, Devices, Music apps, Agents & API), and an account card's scope reads "Your account · <server>". The section pills open their page on top of the current one, so Back walks back through Settings.
- Account: the photo's Remove (and a QR code to change it on the web), "Remove PIN" in red, the web's button styles (Sign out outlined with its icon), no "Password changed." notice (the web has none).
- Profiles: the family from every server in use, saved to and removed from each; the editor lists each server's libraries; "Servers" links to Settings → Servers.
- Languages: "Language you speak" says that Siri listens in the TV's own language.
- Playback: Crossfade between songs (its length and "Not within an album", kept and applied on the person's other devices), the Equalizer (on or off, the preset for all music, Flat), saved to the person's account (`/me/equalizer`), and Remember (the play queue, where the song was), which the TV now honours.
- Notifications: "Where they go" (each channel's status, switch, Test, Settings with the per-notification overrides, New titles "As above"/"Choose", the channel's fields and Remove; Add a channel with the web's kinds and fields, typed with the tvOS keyboard or an iPhone), "WhatsApp" in the description, "For admins" for admins.
- Appearance: Ratings are "You, on every device"; the Sidebar lists the libraries of every server in use (" · <server>" with several).
- Devices: Agents ("Let agents control this app"), which the TV's app control now obeys.
- Music apps: the web's copy (Subsonic and Jellyfin addresses with their apps, "Music app password", a server without music apps), and QR codes for the documentation and ListenBrainz's settings.
- Agents & API: Your tokens (Revoke) and New token (what it's for, its level, when it stops), shown once with a QR code to scan it.
- Servers: Link a device (choose servers, then the address and a 6-digit code), "<name> isn’t answering." with the owner's message, Remove in red.
- This TV's own settings (ratings, crossfade, Home's rows) go to and come from the person's servers (`/me/sync`, `setting:*` entries), as on the web.
- Shared code: the notification channel kinds, fields and payloads move to `@lithium/core` (the web re-exports them).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tv-apps`: the Apple TV settings requirement grows to the web's TV mode, Agents & API included (it supersedes that part of the unarchived `appletv-settings` change).

## Impact

- `apps/appletv/src/app/(app)/settings/*`, `components/settings/*`, new `lib/settingSync.ts`, `lib/profiles.ts`, `lib/crossfade.ts`, `lib/remember.ts`, `lib/agentControl.ts`, `lib/downMessages.ts`, `lib/equalizer.ts`; small hooks in `lib/remote.ts`, `lib/queue.ts`, `lib/homeSections.ts`, `lib/session.tsx`, `app/_layout.tsx`.
- `packages/core`: `channels.ts`; `apps/web/src/lib/channels.ts` re-exports it. No web UI change.
- No server change. The equalizer's sound on Apple TV is another change's (the server applies it); this one only saves the choice.
