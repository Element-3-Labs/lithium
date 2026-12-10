# connections Specification

## Purpose
TBD - created by archiving change connection-override. Update Purpose after archive.

## Requirements

### Requirement: Override from a connection
An admin SHALL be able to override Lithium's data with a connection's: Lithium SHALL erase, for each person mapped to a Plex, Jellyfin or Navidrome connection, their state of the kinds the connection imports (Plex: watch state, history, ratings and copied playlists and collections, as its options choose; Jellyfin and Navidrome: music play state, ratings, Favorites tracks and copied playlists, keeping listening history), then import everything again from the app. For Sonarr and Radarr it SHALL replace the wanted shows or movies, and for Lidarr the followed artists, with the app's whole list, searching nothing and keeping files and downloads. Before it runs, the admin SHALL see per person what will be erased and SHALL type the connection's name to confirm; the server SHALL refuse a name that differs, and an override while that connection syncs. People not mapped SHALL keep everything; a person's playlists made in Lithium SHALL stay. The database SHALL be copied first, keeping the 3 newest copies. Removals SHALL be stamped so a person's other servers don't give the state back, and nothing SHALL be sent to Last.fm or ListenBrainz.

#### Scenario: Plex becomes the truth
- **WHEN** Sam's newer Lithium position, a Lithium rating and a deleted copy of a Plex playlist differ from Plex, and the admin overrides with Plex
- **THEN** Sam has exactly Plex's position and rating, the Plex playlist is there once, Sam's own Lithium playlists stay, and a person not mapped keeps everything

#### Scenario: A favorite comes back
- **WHEN** a favorite imported from Jellyfin was removed in Lithium, and the admin overrides with Jellyfin
- **THEN** it is back in Favorites, the listening history stays, and nothing is queued for a listening service

#### Scenario: Sonarr replaces the wanted shows
- **WHEN** a wanted show isn't in Sonarr, and the admin overrides with Sonarr
- **THEN** that show is no longer wanted, Sonarr's shows are wanted with their monitored seasons, and nothing is searched

#### Scenario: Confirming
- **WHEN** the admin opens Override and hasn't typed the connection's name
- **THEN** "Erase and import" stays disabled, and the server refuses a request whose name differs

#### Scenario: Other servers
- **WHEN** a person's state is erased by an override
- **THEN** its removal is stamped, so the person's other servers forget it too
