## ADDED Requirements

### Requirement: Following an artist from Wanted
Admins SHALL search MusicBrainz artists through `GET /api/v1/discover/search?kind=artist`, each result marked when the artist is already monitored, and follow one through `POST /api/v1/monitored-artists` with a music library, `all` or `future` albums, and an optional quality profile. The artist's name SHALL come from MusicBrainz; an unknown artist SHALL respond `404`, a library of another kind or another monitor `400`, and an artist already followed `409`. Their albums missing from the library SHALL join the wanted list on the artist check, which starts right away. The Wanted page's Music tab SHALL offer "Add an artist".

#### Scenario: An artist not in the library
- **WHEN** an admin adds Sia from Add an artist with all their albums
- **THEN** Sia is listed under Monitored artists, and her albums join Wanted in that music library

#### Scenario: Already followed
- **WHEN** the admin searches for Sia again
- **THEN** the result says "Already monitored" and can't be added twice
