## MODIFIED Requirements

### Requirement: Discover search
Discover SHALL have a search field for the selected kind: movies and shows from TMDB (shows from TVmaze without a key), albums and artists from MusicBrainz. Further results (TMDB pages, MusicBrainz albums) SHALL load as the person scrolls. Results SHALL show the same "In your library" and "Requested" marks as rows, and kids profiles SHALL only see titles for their age.

#### Scenario: Searching music
- **WHEN** a person searches Music for "OK Computer"
- **THEN** the album is listed and opens its page

### Requirement: Row pages
"Show all" on a row SHALL open a page for that row. TMDB rows SHALL load further pages as the person scrolls (up to 10 pages); other rows SHALL show their whole list.

#### Scenario: Show all
- **WHEN** a person chooses "Show all" on "Trending albums"
- **THEN** a page titled "Trending albums" lists the row's albums
