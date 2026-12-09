# music-imports Specification

## Purpose
TBD - created by archiving change music-imports. Update Purpose after archive.

## Requirements

### Requirement: Jellyfin and Navidrome connections
An admin SHALL be able to add a Jellyfin connection with its address and an API key, and a Navidrome connection with its address. The address SHALL start with http:// or https://. The API key SHALL be stored sealed and never returned. Testing a connection SHALL show the app's name and version. Only admins SHALL see or change connections.

#### Scenario: Jellyfin added
- **WHEN** an admin adds Jellyfin with its address and API key and presses Test
- **THEN** the card shows Jellyfin's version and server name, and the key is never sent back

#### Scenario: Jellyfin without a key
- **WHEN** an admin adds Jellyfin without an API key
- **THEN** nothing is saved and the page says Jellyfin needs one

#### Scenario: Not an admin
- **WHEN** a person who isn't an admin asks for the connections
- **THEN** they are refused

### Requirement: People
Jellyfin's users SHALL be mapped to the Lithium people of the same name, and an admin SHALL be able to change or remove each mapping. For Navidrome, an admin SHALL enter each person's Navidrome username and password; the password SHALL be checked with Navidrome before it is saved, stored sealed, and never returned. A person SHALL have at most one Navidrome account per connection.

#### Scenario: Jellyfin users mapped by name
- **WHEN** an admin opens a Jellyfin connection whose user "Alex" matches the Lithium person alex
- **THEN** Alex is mapped to alex

#### Scenario: A wrong Navidrome password
- **WHEN** an admin saves a Navidrome username and a password Navidrome refuses
- **THEN** nothing is saved and the page says Navidrome refused it

#### Scenario: The password stays secret
- **WHEN** an admin opens the people of a Navidrome connection
- **THEN** each account shows whether a password is saved, never the password

### Requirement: Importing music once
Import SHALL bring each mapped person's music from the app: favorites into their Favorites, ratings, play counts and last played dates (where newer than Lithium's), and their music playlists (each copied once). Tracks SHALL match by MusicBrainz id, then by artist, album and title. The result SHALL show the counts and list the tracks Lithium doesn't have. Running it again SHALL add nothing twice. Nothing imported SHALL be sent to Last.fm or ListenBrainz.

#### Scenario: A first import
- **WHEN** an admin presses Import on a Jellyfin connection with alex mapped
- **THEN** alex's Jellyfin favorites are in their Favorites, their play counts and last played dates are on the tracks, their playlists are copied, and the card shows the counts and the unmatched tracks

#### Scenario: Matched by MusicBrainz id
- **WHEN** a track is named differently in the other app but has the same MusicBrainz id
- **THEN** it is found

#### Scenario: Imported again
- **WHEN** the admin presses Import a second time
- **THEN** no favorite, play count or playlist is added twice

#### Scenario: Lithium is newer
- **WHEN** a person played a track in Lithium after its last play in the other app
- **THEN** Lithium's last played date stays

#### Scenario: Not scrobbled
- **WHEN** a person with ListenBrainz linked gets plays and favorites from an import
- **THEN** nothing is sent to ListenBrainz or Last.fm
