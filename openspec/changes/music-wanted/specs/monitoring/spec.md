## ADDED Requirements

### Requirement: Wanted albums
Admins SHALL search MusicBrainz albums (release groups) through `GET /api/v1/discover/search?kind=album`. Each result includes its artist. An album SHALL be addable to a music library's wanted list, and adding it to another kind of library SHALL respond `400`. An album is monitored `all` or `none`.

An album's status SHALL be `available` once a library album is matched to the same MusicBrainz release group, and `downloading` while a linked download is not imported.

Lithium SHALL search for monitored albums on add, on demand and from recent-release feeds. A release SHALL count only when its title starts with the artist and contains the album title.

#### Scenario: Add an album
- **WHEN** an admin adds "1000 Forms of Fear" by Sia to a music library
- **THEN** it is listed under Music as wanted, and the indexers are searched for "Sia" and "1000 Forms of Fear" in the audio category

#### Scenario: Another artist's album
- **WHEN** a release "Other Artist - 1000 Forms of Fear [FLAC]" is found
- **THEN** it is not grabbed for Sia's album
