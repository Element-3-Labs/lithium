## Context
Wanted albums store only their artist's name; monitored artists have a MusicBrainz id. MusicBrainz has no artist pictures: library artists show their own picture or their newest album's (`items::poster_url`).

## Decisions
- **Grouping on the client**, by artist name ignoring case: the list is already loaded whole, and monitored artists come from `GET /monitored-artists`. No new endpoint.
- **The library artist** is found by the server in the wanted title's library: MusicBrainz id first (monitored artists), else the same name ignoring case. Its id gives the name its link, and `poster_url` its picture.
- **Route**: `?kind=album&artist=<name>`, so Back and links keep working. An unknown name (the artist just stopped, no albums) shows all artists.
- **Round tiles** for artists, square covers for albums, as in Add an artist's results.

## Risks
- Two artists with the same name in one library: the first one's page and picture.
- Albums whose artist credit differs ("A & B") make their own tile.
