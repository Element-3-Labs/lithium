## ADDED Requirements

### Requirement: Wanted music by artist
Wanted › Music SHALL show one tile per artist: each artist of the wanted albums (named as the album credits them, ignoring case) and each monitored artist, by name. A tile SHALL show the artist's picture (the library artist's when they are in the music library, else their newest wanted album's cover), their name, and how many albums are wanted, or for a monitored artist with none, whether every album or only new ones join. Opening a tile SHALL show that artist's wanted albums, whether they're monitored with a way to stop it, and a way back to all artists. The artist's name SHALL link to their library page when they're in the library.

`WantedEntry` (albums) SHALL carry `artist_item_id` and `artist_poster_url`, and `MonitoredArtist` `item_id` and `poster_url`: the library artist in the same library, by MusicBrainz id, else by name ignoring case.

#### Scenario: Albums by an artist of the library
- **WHEN** "Homework" by Daft Punk is wanted and Daft Punk is in the music library
- **THEN** Wanted › Music shows a Daft Punk tile with the library's picture and "1 album wanted", and opening it lists Homework, with Daft Punk linking to their page

#### Scenario: A monitored artist with no albums yet
- **WHEN** Justice is monitored for new albums and none is wanted
- **THEN** a Justice tile says "New albums", and opening it offers Stop monitoring; once stopped, the tile goes
