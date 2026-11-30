## MODIFIED Requirements

### Requirement: Server administration
A "Servers" entry SHALL appear in the navigation when the person is owner or admin on at least one of their servers, listing those servers by name. Choosing one SHALL open its administration in one frame: the server's name as title, and one row of section links: Overview, Libraries, Matches, Wanted, Calendar, Downloads, Users, Server, Posters and info, Indexers, Quality, Download settings, Subtitles. It SHALL open on the Overview. Administration pages SHALL act only on the chosen server. Item management (match, refresh info, rating) SHALL show only to admins of that item's server.
- **Matches section:** lists the doubtful and unmatched titles, each with its file, its current match, why it's doubtful in plain words, and the best alternative. Each row offers "Looks right", "Use [alternative]" and "Fix…".
- **Fix match:** searches the provider by title (and year) and lists results with posters, so a title is fixed by choosing one. Entering a provider id stays available under Advanced.
- **Title pages** SHALL show admins when a match is doubtful, and why.

#### Scenario: Viewer only
- **WHEN** someone is a plain user on all their servers
- **THEN** there is no "Servers" entry

#### Scenario: Open a server
- **WHEN** an admin chooses the server "mac" under Servers
- **THEN** the page is titled "mac", the Overview section is current, and the settings sections are in the same row of links

#### Scenario: Fix SEVEN from the list
- **WHEN** an admin opens Matches and *SEVEN* is listed with "year differs" and the alternative *Se7en* (1995)
- **THEN** "Use Se7en (1995)" matches it and the row disappears
