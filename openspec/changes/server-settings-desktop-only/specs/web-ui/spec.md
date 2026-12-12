## ADDED Requirements

### Requirement: Server settings only in the desktop app and the browser
A server's settings SHALL be offered only in the desktop app and in a web browser. Every other app (iOS and iPadOS, Android on phones, tablets and TVs, Tizen, webOS, Xbox) SHALL offer, at any screen size, only the administration followed day to day: the Overview with all its tabs, Downloads, Wanted, Jobs and Requests. On a phone-sized screen the existing narrower set (Status, Requests, Downloads) SHALL stay.

In those apps:
- the Settings link, its groups (Posters and info, Matches, AI matches, Indexers, Release rules, Download settings, Subtitles, Users, Name and access, Network shares, Connections, Notifications, Backups, AI models) and Libraries SHALL NOT be shown;
- links elsewhere that lead into these pages SHALL NOT be shown: the setup checklist's server steps, the server warnings on Home, the Overview's links into settings, the quick finder's settings sections;
- a settings page opened by its address SHALL show a notice that it is made for the desktop app or a browser, with a link back to the server's Overview, and nothing of the page itself.

Discover, Requests, Calendar and the request and stream actions SHALL stay in every app. Personal settings (account, playback, profiles, devices, languages, notifications, agents, music apps) SHALL stay in every app.

#### Scenario: An iPad shows no server settings
- **WHEN** an admin opens their server in the iPad app, in a window as wide as a laptop's
- **THEN** the server's sections are Overview, Downloads, Wanted, Jobs and Requests, and there is no Settings or Libraries link

#### Scenario: A settings address in a TV app
- **WHEN** an admin in the Android TV app opens the address of the server's Indexers page
- **THEN** the page says it is made for the desktop app or a browser, links back to the Overview, and shows no indexer

#### Scenario: Home links stay inside what the app offers
- **WHEN** a server warning on Home points at the Backups settings, in the iPhone or iPad app
- **THEN** the warning shows without a link into the settings

#### Scenario: The desktop app and a browser keep everything
- **WHEN** an admin opens their server in the desktop app or in a web browser
- **THEN** the Settings link and all its groups are there, as before

#### Scenario: Torrent features stay
- **WHEN** a person uses the App Store build of the iPhone app
- **THEN** Discover, Calendar and Requests are in the app, and titles offer Request and Stream where the server allows them
