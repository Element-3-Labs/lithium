# scrobbling Specification

## Purpose
TBD - created by archiving change scrobbling. Update Purpose after archive.

## Requirements

### Requirement: Linking a listening history
A person SHALL be able to link ListenBrainz with their user token (checked before it is saved) and Last.fm by approving Lithium on last.fm, see each link's state and last error, turn it off, and remove it. Tokens and session keys SHALL be stored sealed and never returned.

#### Scenario: A wrong ListenBrainz token
- **WHEN** a person saves a token ListenBrainz refuses
- **THEN** nothing is saved and the page says the token was refused

#### Scenario: Last.fm approved
- **WHEN** a person presses Connect, approves Lithium on last.fm and comes back
- **THEN** Last.fm shows as linked with their Last.fm name

#### Scenario: Last.fm without a key
- **WHEN** neither the build nor the admin provides a Last.fm API key
- **THEN** Last.fm can't be connected and the page says an admin can add a key

### Requirement: Plays are sent once
A track played to the end (90%) by a linked person SHALL be sent to each of their enabled services once, from the app, casting, Subsonic apps and offline downloads (at the time it was played); a track starting SHALL be sent as "now playing". Plays brought by imports (Plex, device sync, past plays) SHALL never be sent. Sends that fail SHALL be retried later, and the last error shown.

#### Scenario: A track played to the end
- **WHEN** a person with ListenBrainz linked plays a track to the end
- **THEN** ListenBrainz receives one listen with its artist, title and album

#### Scenario: A track skipped halfway
- **WHEN** they skip a track at half its length
- **THEN** nothing is sent

#### Scenario: The service is down
- **WHEN** ListenBrainz answers 503
- **THEN** the play is sent again later, once

#### Scenario: Not music
- **WHEN** they finish a movie
- **THEN** nothing is sent

### Requirement: Loved tracks
Adding a track to Favorites SHALL love it on Last.fm, and removing it SHALL unlove it.

#### Scenario: A favorite
- **WHEN** a person with Last.fm linked adds a track to Favorites
- **THEN** Last.fm receives `track.love` for it

### Requirement: Importing past plays
A person SHALL be able to import their past listens from a linked service once on demand: matched tracks gain plays at their time and play counts, Last.fm loved tracks join Favorites, and a second import adds nothing twice. Nothing imported SHALL be sent back. The page SHALL show how many plays were added and how many tracks weren't in the library.

#### Scenario: Import twice
- **WHEN** a person imports 3 listens of a track in the library and 1 of a track that isn't, then imports again
- **THEN** the track has 3 plays, 1 listen is reported not found, and the second import adds nothing
