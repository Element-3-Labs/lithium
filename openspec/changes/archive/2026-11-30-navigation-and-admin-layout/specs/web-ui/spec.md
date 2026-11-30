## MODIFIED Requirements

### Requirement: Navigation shell and setup checklist
Every signed-in page SHALL share one sidebar navigation that collapses into a menu on narrow screens. From the top, it SHALL show:
- the logo;
- Home and Search, then the libraries of every server (no section title);
- at the bottom: Server (for owners and admins, listing their servers by name), Settings, the signed-in person (an icon-sized avatar and name, styled like the other entries) and Switch profile when other profiles exist.

Until setup is complete (owner, at least one library, a TMDB key, more than one account), admins SHALL see a checklist naming the next step with a button that does it; hiding the checklist SHALL be remembered with the account.

#### Scenario: Next step is the TMDB key
- **WHEN** an admin has a library but no TMDB key
- **THEN** the checklist names "Add a TMDB key" as the next step with a button that opens that setting

#### Scenario: Libraries come right after Search
- **WHEN** a person with a Movies and a TV Shows library looks at the sidebar
- **THEN** Movies and TV Shows follow Search directly, and Server and Settings sit at the bottom

### Requirement: Users and settings
Admins SHALL list, create, edit (display name, role, password reset) and delete accounts, with the same rules the API enforces. Every user SHALL be able to change their display name and password and see and sign out their devices. Settings → Account SHALL end with "Sign out", which signs this device out of every server while keeping them listed. Admins SHALL set the TMDB key (never displayed after saving) and the metadata language.

#### Scenario: Add a household member
- **WHEN** the owner creates the account "kid" and grants it the Movies library
- **THEN** "kid" can sign in and sees only Movies

#### Scenario: Sign out
- **WHEN** a person chooses Sign out in Settings → Account
- **THEN** the device is signed out of all their servers and shows the sign-in page

### Requirement: Simple by default
Server paths, ids, provider ids and expert fields SHALL be hidden unless the user's **Advanced** preference is on; the preference is stored with the account, so it follows the user to every device. The "Advanced settings" switch SHALL sit at the top right of the Settings pages and of a server's settings sections. Copy SHALL use plain words ("folder", "posters", "can see") instead of technical terms.

#### Scenario: Advanced off
- **WHEN** Advanced is off
- **THEN** library cards and item pages show no server paths or ids

#### Scenario: Where the switch is
- **WHEN** an admin opens a server's Indexers settings
- **THEN** "Advanced settings" shows to the right of the server's name

### Requirement: Adapts to artwork
On an item page, and around the focused item in browse grids and TV mode, the web UI SHALL tint its background, accent colour and focus indicator from that item's artwork palette, transitioning smoothly (no transition with reduced motion). The player SHALL use the palette of the title playing, following it when Up next or the episode list switches episodes, and SHALL give back the colours of the page under it when it closes. Text SHALL keep at least WCAG AA contrast against the tinted background. Items without a palette SHALL use the default theme, or keep the colours around them in the player.

#### Scenario: Movie page takes the poster's colours
- **WHEN** a user opens a movie whose poster is mostly deep blue with an orange title
- **THEN** the page background turns deep blue and buttons and focus take the orange accent

#### Scenario: No artwork
- **WHEN** an item has no poster
- **THEN** the page uses the default charcoal and amber theme

#### Scenario: Next episode in the player
- **WHEN** Up next starts an episode with a different palette
- **THEN** the player's accent changes to that episode's, and closing the player brings back the title page's accent

### Requirement: Server administration
A "Server" entry SHALL appear in the navigation when the person is owner or admin on at least one of their servers, listing those servers by name. Choosing one SHALL open its administration in one frame: the server's name as title, and one row of section links: Overview, Libraries, Wanted, Calendar, Downloads, Users, Server, Posters and info, Indexers, Quality, Download settings, Subtitles. It SHALL open on the Overview. Administration pages SHALL act only on the chosen server. Item management (match, refresh info, rating) SHALL show only to admins of that item's server.

#### Scenario: Viewer only
- **WHEN** someone is a plain user on all their servers
- **THEN** there is no "Server" entry

#### Scenario: Open a server
- **WHEN** an admin chooses the server "mac" under Server
- **THEN** the page is titled "mac", the Overview section is current, and the settings sections are in the same row of links
