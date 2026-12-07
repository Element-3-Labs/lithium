# Tasks

## 1. Personal settings

- [x] 1.1 Move the device controls into `components/settings/` (DeviceControls, EqualizerSettings, SidebarSettings, VoiceKey) and add `SettingsSection` with the scope chip.
- [x] 1.2 New pages Languages and Appearance; Playback, Notifications and Devices take their sections; Account keeps profile, privacy, sign-in and sign out.
- [x] 1.3 `SettingsLayout`: the new list, and the Servers sub-navigation.
- [x] 1.4 Redirect `/settings/sidebar` and `/settings/voice`; links in AppNav and HomeSettings point to Appearance.

## 2. Server settings

- [x] 2.1 `ServerLayout`: groups Libraries, Downloads, People, Server with a sub-navigation each; the pending badge on People.

## 3. Cards

- [x] 3.1 `SettingsSection` renders a `SettingsCard` (icon, scope badge, status); personal pages and the server pages Posters and info, Subtitles, Email, Name and access, Indexers, Release rules and AI models use cards; e2e scripts open the cards they need.

## 4. Checks

- [x] 4.1 Update the e2e scripts that open settings pages; `pnpm typecheck && pnpm test`.
- [x] 4.2 Run languages and notification-channels e2e in Chrome on a blank server.
- [x] 4.3 `/impeccable audit` on the settings pages.
