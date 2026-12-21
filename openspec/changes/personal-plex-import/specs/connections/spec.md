## ADDED Requirements

### Requirement: A person's own Plex
A signed-in person SHALL be able to connect their own Plex account from Watch history, without being an admin: sign in with Plex's code, then choose one server the account opens, owned or shared with it, and which of watched state, play history, playlists (each chosen) and ratings come over. The import SHALL write only to that person's account, SHALL run when they ask and every hour after, and SHALL stop when they disconnect, keeping what came over. Library collections SHALL NOT come over. A title in a library the person can't see SHALL NOT come over (watched state, rating, play or playlist entry), for a person's own Plex and for each person of an admin's connection; the result SHALL count them. On a server the account doesn't own, dated play history SHALL be skipped and the result SHALL say why. The Plex token SHALL be stored sealed and never returned. Admins' connection lists and actions SHALL NOT show or reach a person's Plex, and nobody else SHALL reach it.

#### Scenario: A shared server
- **WHEN** Rita signs in with Plex, chooses a server shared with her, ticks one of its playlists and imports
- **THEN** the titles she watched there are watched on her account only, the playlist is hers, the result counts them and says dated plays come only from the server's owner

#### Scenario: A library she can't see
- **WHEN** Rita imports titles from a library she wasn't given
- **THEN** nothing of them comes to her account, the result counts them as in libraries she can't see, and once given the library the next import brings them

#### Scenario: Out of the admins' view
- **WHEN** an admin lists or opens the server's connections
- **THEN** Rita's Plex isn't listed, and opening or deleting it by its id is refused as not found

#### Scenario: Disconnecting
- **WHEN** Rita disconnects
- **THEN** her Plex sign-in is removed, the hourly import stops, and what came over stays
