## MODIFIED Requirements

### Requirement: Titles that aren't here
Opening a discovered title SHALL open its title page. When no server has it, the page SHALL show its details, fetched by the app: poster, backdrop, overview, genres, runtime, scores and cast, or an artist's albums. People who may ask SHALL see a "Request to add" button that sends `POST /requests` to a server that lets them ask; when several servers let them ask, they SHALL choose which one, and with one server they SHALL not be asked. For shows, the TVmaze id SHALL be found from the TheTVDB or IMDb id with TVmaze's lookup. A title already asked for on any of these servers SHALL show the request's state instead. People who may not ask SHALL see the details without the button.

#### Scenario: Request from Discover
- **WHEN** a person opens an album from Discover that no server has, and requests it
- **THEN** the request is listed under Requests

#### Scenario: Show from TMDB
- **WHEN** a person requests the show `thetvdb-81189`
- **THEN** the request carries its TVmaze id, 169

#### Scenario: Choosing the server
- **WHEN** two of a person's servers let them ask, and they choose "Request to add"
- **THEN** the dialog asks which server to send it to; with one server it doesn't ask

## ADDED Requirements

### Requirement: Trailers and previews
The not-here view SHALL offer a movie's or show's trailer from TMDB (a YouTube video) when there is one, played in a dialog with a link to watch it on YouTube. An album SHALL list its tracks from MusicBrainz, each with a 30-second preview from the iTunes Search API when one matches; one preview SHALL play at a time.

#### Scenario: Album preview
- **WHEN** a person opens an album that isn't here and plays its second track
- **THEN** its preview plays, and playing another track stops it

### Requirement: Show seasons and air dates
The not-here view of a show SHALL list its seasons and each season's episodes with air dates, and SHALL say when the next episode airs and when the next season premieres (or that it is announced). A show page in a library SHALL show the same next episode and next season line, looked up on TVmaze by its TheTVDB or IMDb id, and nothing when it is unknown or ended.

#### Scenario: Upcoming episode
- **WHEN** a person opens a show whose next episode airs on 12 January
- **THEN** the page says "Next episode" with its number, title and that date

### Requirement: Discover search
Discover SHALL have a search field for the selected kind: movies and shows from TMDB (shows from TVmaze without a key), albums and artists from MusicBrainz. Results SHALL show the same "In your library" and "Requested" marks as rows, and kids profiles SHALL only see titles for their age.

#### Scenario: Searching music
- **WHEN** a person searches Music for "OK Computer"
- **THEN** the album is listed and opens its page

### Requirement: Row pages
"Show all" on a row SHALL open a page for that row. TMDB rows SHALL load further pages on demand; other rows SHALL show their whole list.

#### Scenario: Show all
- **WHEN** a person chooses "Show all" on "Trending albums"
- **THEN** a page titled "Trending albums" lists the row's albums

### Requirement: Back navigation
Every page but Home SHALL have a Back control when there is a page to go back to. In the desktop app, the mouse's back and forward buttons SHALL go back and forward.

#### Scenario: Back from a title
- **WHEN** a person opens a title from Discover and chooses Back
- **THEN** Discover shows again
