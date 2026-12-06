## ADDED Requirements

### Requirement: Personal settings are grouped by subject
Personal settings SHALL list, in order: Account, Languages, Playback, Notifications, Appearance, Devices, Agents & API, Servers. Each setting SHALL appear on exactly one page.

#### Scenario: Notifications live in one place
- **WHEN** a person opens Settings → Notifications
- **THEN** they find the notifications, their channels, and the pop-ups on this device on that page
- **AND** no other personal page has notification switches

#### Scenario: Servers has its own sub-navigation
- **WHEN** a person opens Settings → Servers
- **THEN** a sub-navigation offers Your servers, Household and Shared with me

### Requirement: Each section says where it applies
A settings section SHALL show a scope chip: "This device" for settings stored on the device, "You, on every device" for settings that follow the person, "Your account" for settings stored on a server, followed by the server's name when the person has several servers.

#### Scenario: A device setting
- **WHEN** a person opens Playback
- **THEN** Crossfade shows "This device" and Equalizer shows "You, on every device"

### Requirement: Server settings are grouped by task
Server settings SHALL be grouped as Libraries (Posters and info, Matches, AI matches), Downloads (Indexers, Release rules, Download settings, Subtitles), People (Users, Requests) and Server (Name and access, Network shares, Connections, Email, AI models). Each group SHALL have its own sub-navigation. Wanted and Jobs SHALL stay top-level pages.

#### Scenario: Pending requests show on the group
- **WHEN** requests are waiting for an admin
- **THEN** the People group shows the pending count

### Requirement: Old addresses keep working
`/settings/sidebar` SHALL redirect to `/settings/appearance`, and `/settings/voice` SHALL redirect to `/settings/devices`.

#### Scenario: A saved link to the sidebar settings
- **WHEN** a person opens `/settings/sidebar`
- **THEN** Appearance opens, with the sidebar section

### Requirement: Settings sections are cards
A settings page made of several sections SHALL show each section as a card with an icon, its name, its scope chip (personal settings) and a one-line status of its current state. A card SHALL open to its settings with a click, Enter or Space. A card holding the page's main task SHALL start open.

#### Scenario: A switch's state without opening it
- **WHEN** a person opens Playback with crossfade set to 6 seconds
- **THEN** the Crossfade card reads "6 seconds" while closed
