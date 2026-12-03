# Spec Delta

## Purpose
Lets admins connect Plex, Sonarr, Radarr and Lidarr, so Lithium takes over people's watch state and the monitored titles, and keeps up while both run.

## ADDED Requirements

### Requirement: Connections
An admin SHALL be able to add a Plex, Sonarr, Radarr or Lidarr connection: its address and key (Plex by signing in with its PIN link, or a token), test it, sync it now, and see its last sync (counts, unmatched titles, last problem). Keys and tokens SHALL be stored encrypted and never returned by the API. Each connection SHALL sync every hour, one run at a time, and SHALL never write to the other app.

#### Scenario: A wrong key
- **WHEN** an admin tests a Radarr connection with a wrong API key
- **THEN** it says Radarr refused the key, and nothing syncs

### Requirement: Plex people
A Plex connection SHALL list its Plex Home users, each mapped to a Lithium person (by name by default) or not synced. Each mapped person SHALL be read with their own Plex user.

#### Scenario: Mapping
- **WHEN** a Plex Home has Alex and Sam, and Lithium has alex and sam
- **THEN** both are mapped, and each one's Plex state goes to their own Lithium account

### Requirement: Watch state from Plex
For each mapped person, the sync SHALL match Plex movies, episodes and tracks to Lithium items by provider ids (TMDB, IMDb, TheTVDB, MusicBrainz; episodes by their show and number; else title and year). It SHALL apply watched marks and resume positions when Plex's last view is newer than Lithium's, and leave newer Lithium state alone.

#### Scenario: Watched in Plex
- **WHEN** Sam watched a movie in Plex yesterday and never played it in Lithium
- **THEN** after the sync, it is watched for Sam in Lithium

#### Scenario: Newer in Lithium
- **WHEN** Sam stopped an episode at 20 minutes in Lithium after stopping at 5 minutes in Plex
- **THEN** the sync leaves Lithium's 20 minutes

### Requirement: History, playlists and ratings from Plex
The sync SHALL add Plex plays as Lithium plays at their dates, once. It SHALL copy each person's Plex playlists into their own Lithium playlists ("From Plex"), and the libraries' collections into playlists the admin owns and shares with the library's viewers, adding new items in order and removing none. It SHALL copy each person's ratings.

#### Scenario: A playlist
- **WHEN** Alex has a Plex playlist "Road trip" of 12 songs Lithium has
- **THEN** Alex has a Lithium playlist "Road trip" with those 12 songs

### Requirement: Chosen Plex playlists
The admin SHALL choose which Plex playlists and collections are copied. A new Plex connection SHALL copy none until some are chosen; a connection made before this choice existed SHALL keep copying all of them.

#### Scenario: Choosing before the sync
- **WHEN** an admin connects Plex, opens its card and ticks "Road trip"
- **THEN** the next sync copies "Road trip" and no other Plex playlist or collection

### Requirement: Monitored titles from the *arr apps
A Radarr, Sonarr or Lidarr connection SHALL add its monitored movies, shows and albums to Lithium's wanted titles, in the library chosen for each kind, with quality profiles mapped by name (else the library's). It SHALL follow Sonarr's monitored seasons. Titles already wanted SHALL be left as they are. New wanted titles SHALL be searched only when the admin turned "Search when added" on.

#### Scenario: Radarr
- **WHEN** Radarr monitors 40 movies, 5 of them already wanted in Lithium
- **THEN** the sync adds 35 wanted movies, and says 5 were already there
