## MODIFIED Requirements

### Requirement: Navigation shell and setup checklist
Every signed-in page SHALL share one sidebar navigation that collapses into a menu on narrow screens. From the top, it SHALL show:
- the logo;
- Home and Search, then the libraries of every server (no section title);
- at the bottom: Servers (for owners and admins, listing their servers by name), Settings, the signed-in person (an icon-sized avatar and name, styled like the other entries) and Switch profile when other profiles exist.

Until setup is complete (owner, at least one library, a TMDB key, more than one account), admins SHALL see a checklist naming the next step with a button that does it; hiding the checklist SHALL be remembered with the account.

#### Scenario: Next step is the TMDB key
- **WHEN** an admin has a library but no TMDB key
- **THEN** the checklist names "Add a TMDB key" as the next step with a button that opens that setting

#### Scenario: Libraries come right after Search
- **WHEN** a person with a Movies and a TV Shows library looks at the sidebar
- **THEN** Movies and TV Shows follow Search directly, and Servers and Settings sit at the bottom

### Requirement: Server administration
A "Servers" entry SHALL appear in the navigation when the person is owner or admin on at least one of their servers, listing those servers by name. Choosing one SHALL open its administration in one frame: the server's name as title, and one row of section links: Overview, Libraries, Wanted, Calendar, Downloads, Users, Server, Posters and info, Indexers, Quality, Download settings, Subtitles. It SHALL open on the Overview. Administration pages SHALL act only on the chosen server. Item management (match, refresh info, rating) SHALL show only to admins of that item's server.

#### Scenario: Viewer only
- **WHEN** someone is a plain user on all their servers
- **THEN** there is no "Servers" entry

#### Scenario: Open a server
- **WHEN** an admin chooses the server "mac" under Servers
- **THEN** the page is titled "mac", the Overview section is current, and the settings sections are in the same row of links

### Requirement: Library view controls
A library page SHALL let the person choose the order (Title, Date added, Release year, Rating, Recently watched), flip it, show only unwatched titles, and pick one genre. The choice SHALL be kept in the page address, so Back and shared links keep it, and SHALL be remembered per library on the device. Every control SHALL work with a D-pad. The title count SHALL say when filters apply, and an empty result SHALL offer to clear them. The grid SHALL load the next titles on its own as its end comes into view (by scrolling, or by moving focus there with a D-pad), keeping the order, filters and search. It SHALL show that more is loading, and say when every title is shown.

#### Scenario: Newest first
- **WHEN** a person sorts Movies by Release year
- **THEN** the newest film is first, and flipping the order puts it last

#### Scenario: Coming back
- **WHEN** a person filters to Drama, opens a film and goes back
- **THEN** the library still shows only dramas in the same order

#### Scenario: Scrolling a big library
- **WHEN** a person scrolls to the end of the first 120 titles of a library sorted by rating
- **THEN** the next titles in that order appear without pressing anything, until all are shown
