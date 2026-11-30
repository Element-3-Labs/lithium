# Spec Delta

## ADDED Requirements

### Requirement: Several servers
The web UI SHALL keep, on the device, a list of servers the person is signed in to, each with its own session. When a server serves the page, it SHALL be the first entry. "Add a server" SHALL ask for an address, check that a Lithium server answers there, and show that server's sign-in. Settings → Servers SHALL list the servers, sign in to one again, and remove one. A server that refuses its session SHALL ask for a new sign-in without signing the person out of the others.

#### Scenario: Second server
- **WHEN** someone signed in to their friend's server adds their parents' server
- **THEN** both servers' libraries appear, and neither needs the other

#### Scenario: One server refuses
- **WHEN** one server revokes the device
- **THEN** that server shows "Sign in again" and the content of the other servers stays available

### Requirement: Content from every server
Home SHALL show "Continue watching" from every server, most recent first, and the library shelves of every server. When the person has more than one server, every library SHALL show its server's name next to the library's name, in the navigation and on Home.

#### Scenario: Two movie libraries
- **WHEN** two servers each have a library named "Movies"
- **THEN** the navigation shows "Movies · Claudy" and "Movies · Home"

### Requirement: One page per title
A movie, show, artist or album SHALL open on one page, whichever servers have it. Copies SHALL be matched by provider id. A show's seasons and episodes SHALL be merged by number. When a title or episode has several sources, Play SHALL ask which one to play, listing the server, the library and the version (resolution, HDR, size), with each source's resume position. With one source, Play SHALL start it at once. The page SHALL show the most recent progress across sources. Playing SHALL save progress on the server played from.

#### Scenario: Film on two servers
- **WHEN** a film is on two servers and the person presses Play
- **THEN** they choose "Claudy · Movies · 4K HDR" or "Home · Movies · 1080p", and it plays from the chosen server

#### Scenario: Episode on one server only
- **WHEN** a show is on two servers but episode 5 only on one
- **THEN** the merged season lists episode 5, and Play starts it from that server without asking

### Requirement: Search
A search field in the navigation (also reachable with the remote) SHALL search every server, show one result per title, and say when a title has several sources.

#### Scenario: Same film twice
- **WHEN** the person searches "Big Buck" and the film is on two servers
- **THEN** one result shows, marked "2 sources"

### Requirement: Server administration
A "Server" entry SHALL appear in the navigation when the person is owner or admin on at least one of their servers. It SHALL open the administration of that server (libraries, users, wanted, calendar, downloads, server settings), after choosing the server when there are several. Administration pages SHALL act only on the chosen server. Item management (match, refresh info, rating) SHALL show only to admins of that item's server.

#### Scenario: Viewer only
- **WHEN** someone is a plain user on all their servers
- **THEN** there is no "Server" entry
