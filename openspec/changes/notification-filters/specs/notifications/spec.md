## ADDED Requirements

### Requirement: New titles are told once their details are in
New-media notices ("N new in <library>", new episodes, new albums) SHALL be sent once the new movies, shows and albums have left metadata matching, or 30 minutes after the scan that found them. Scans of the same library in that time SHALL make one notice.

#### Scenario: Waiting for details
- **WHEN** a scan adds a movie whose details are still being fetched
- **THEN** nothing is sent until its details are in, or 30 minutes have passed

### Requirement: Each person's list holds only what they may see and chose
A new-media notice SHALL list, for each person and channel, only the titles that person may see (library access, age limit, chosen languages, shown titles) and that the channel's filters keep. A notice with nothing left SHALL NOT be sent. Server channels SHALL list only shown titles that their filters keep.

#### Scenario: An age limit
- **WHEN** a scan adds a film rated 16 and one rated 6, and Sam's age limit is 12
- **THEN** Sam's notice says "1 new in Movies" and lists only the film rated 6

### Requirement: Filters
A person SHALL choose libraries (every library, or chosen ones), genres to skip, and what counts as new: movies, new shows, new seasons, specials, albums, videos. Specials are off by default; everything else is on. Each of the person's channels SHALL use these ("As above") unless it sets its own. Server channels SHALL choose genres to skip and what counts as new, beside their libraries. A person's libraries SHALL be kept per server and not synced to the person's other servers.

#### Scenario: A channel of its own
- **WHEN** Alex keeps every library, but their Telegram channel chooses only Movies
- **THEN** new shows reach Alex's other channels and not Telegram

#### Scenario: Skipping a genre
- **WHEN** Alex skips Horror and a scan adds two films, one of them Horror
- **THEN** Alex's notice lists only the other film

### Requirement: Albums and first scans
A music library's new titles SHALL be told by album ("Album (Artist)", with its cover). A library's first scan SHALL send one notice, "<Library> is ready: N titles". A title of the same library, kind, title and year announced in the last 30 days SHALL NOT be announced again.

#### Scenario: A new library
- **WHEN** an admin adds a Movies library holding 2,000 films
- **THEN** people get "Movies is ready: 2,000 titles", not a list

### Requirement: Channel addresses stay off the server's network
A non-admin's webhook, Discord, Slack or ntfy address SHALL NOT resolve to a loopback, private, link-local or unique-local address. It SHALL be refused when saved and not delivered to when sending. Admins MAY use such addresses.

#### Scenario: A user aims at the router
- **WHEN** a user saves a webhook to `http://192.168.1.1/hook`
- **THEN** it is refused: "the address points at the server's own network"
