## 1. Shared code

- [x] 1.1 `@lithium/core` `channels.ts` (kinds, fields, overrides, payloads); the web's `lib/channels.ts` re-exports it

## 2. Settings frame

- [x] 2.1 `perServer` pages with "Settings for" pills; section pills push (Back walks back); scope "Your account · <server>"
- [x] 2.2 Agents & API page (Your tokens, New token shown once with a QR code)

## 3. Pages

- [x] 3.1 Account: photo Remove and QR, red Remove PIN, button styles, no "Password changed."
- [x] 3.2 Profiles across every server in use (`lib/profiles.ts`), Servers link
- [x] 3.3 Languages hint
- [x] 3.4 Playback: Crossfade, Equalizer (`/me/equalizer`), Remember (honoured by `lib/queue.ts`)
- [x] 3.5 Notifications: Where they go (channels, Add a channel), WhatsApp, For admins
- [x] 3.6 Appearance: Ratings everywhere, Sidebar from every server
- [x] 3.7 Devices: Agents (honoured by `lib/remote.ts`)
- [x] 3.8 Music apps copy, Jellyfin, QR links
- [x] 3.9 Servers: Link a device, down text and owner's message, red Remove

## 4. Sync

- [x] 4.1 `lib/settingSync.ts`: ratings, crossfade and Home's rows through `/me/sync`, with tests

## 5. Checks

- [x] 5.1 `pnpm --filter appletv typecheck && pnpm --filter appletv test`; core and web typecheck and tests touched
- [x] 5.2 The simulator: Settings pages, server pills, Agents & API, Notifications channels (screenshots)
- [x] 5.3 `apps/web/tests/e2e/appletv.mjs` covers Agents & API in the sections (XCUITest is broken on this Mac: not run)
- [x] 5.4 README's Settings paragraph
