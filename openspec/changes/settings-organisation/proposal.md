# Proposal

## Why

Settings grew page by page. Personal settings mixed what belongs to this device with what follows the person, so the same subject (notifications) showed up in two places. Server settings were one flat list of a dozen pages. People could not tell where a setting lives or what it affects.

## What Changes

- **Personal settings, by subject:** Account, Languages, Playback, Notifications, Appearance, Devices, Agents & API, Servers.
  - Account keeps only the profile, privacy, sign-in and sign out.
  - Languages: your languages, and spoken replies on this device.
  - Playback: media keys, crossfade, equalizer, what is remembered, offline.
  - Notifications: the notifications and channels, plus "Pop-ups on this device".
  - Appearance: floating UI, colors from the artwork, the navigation sound, and the sidebar.
  - Devices: casting, agents driving this app, and the voice key on the desktop app.
  - Servers has its own sub-navigation: Your servers, Household, Shared with me.
- **Sections are cards**, as on the Account page: an icon, a name, a one-line status (On/Off, a count, the current choice) and a chevron; a card opens to its settings. Cards holding a page's main task start open. Appearance puts its three switches in one "Look and feel" card, next to Sidebar. Pages that are one list (Household, Your servers, Network shares) keep their frame.
- **Scope chips.** Each section says where it applies: "This device", "You, on every device" or "Your account" (with the server's name when there are several).
- **Server settings, by task, in plain words:**
  - Libraries: Posters and info, Matches, AI matches.
  - Downloads: Indexers, Release rules, Download settings, Subtitles.
  - People: Users, Requests (with the pending count).
  - Server: Name and access, Network shares, Connections, Email, AI models.
  - Wanted and Jobs stay top-level pages.
- **Old addresses still work:** `/settings/sidebar` opens Appearance, `/settings/voice` opens Devices.

## Capabilities

### New Capabilities
- `settings-organisation`: where each setting lives, and how a section says its scope.

### Modified Capabilities
None. The settings themselves don't change.

## Impact

- Web only: `SettingsLayout`, `ServerLayout`, the pages under `pages/settings/`, new `components/settings/*`.
- E2E scripts that open settings pages follow the new addresses.
