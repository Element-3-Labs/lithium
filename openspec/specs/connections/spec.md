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

### Requirement: Rescan Plex after a download
After a download is imported, Lithium SHALL ask the server's Plex connection (the admins' one, not a person's own Plex) to rescan each folder the import touched: the folders of the imported files and of files an upgrade replaced, each folder once. A folder inside a folder of one of Plex's libraries SHALL be scanned alone in that library. When no Plex library folder holds it, Lithium SHALL rescan in full every Plex library of the same kind (movies for a movie, shows for an episode, music for an album). The Plex connection SHALL have the option "Rescan Plex after each download", on by default and on for connections made before it existed. Turned off, nothing SHALL be sent to Plex. The rescan SHALL NOT delay or fail the import: when Plex refuses or can't be reached, the import SHALL be recorded as successful and the reason SHALL be logged.

#### Scenario: Plex sees the same folders
- **WHEN** a movie is imported into `/media/Movies/The Matrix (1999)` and Plex's Movies library has the folder `/media/Movies`
- **THEN** Plex is asked to scan `/media/Movies/The Matrix (1999)` in its Movies library, and no other library

#### Scenario: Plex sees other paths
- **WHEN** an episode is imported and no Plex library folder holds its folder
- **THEN** every Plex library of shows is rescanned in full, and the movie and music libraries aren't

#### Scenario: An upgrade
- **WHEN** a better release replaces a movie's file in another folder
- **THEN** Plex is asked to scan both the new file's folder and the replaced file's folder

#### Scenario: Option off
- **WHEN** an admin turns off "Rescan Plex after each download" on the Plex card and a download is imported
- **THEN** Plex receives no rescan request

#### Scenario: Plex is down
- **WHEN** a download is imported and Plex can't be reached
- **THEN** the download shows as imported with no import error, and the server log says why Plex wasn't rescanned

#### Scenario: A person's own Plex
- **WHEN** a person connected their own Plex from Watch history, and a download is imported
- **THEN** their Plex receives no rescan request
