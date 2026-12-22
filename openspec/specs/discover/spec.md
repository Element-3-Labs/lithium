# discover Specification

## Purpose
TBD - created by archiving change discover. Update Purpose after archive.

## Requirements

### Requirement: Discover rows
The app SHALL build Discover's rows itself from public sources, without asking servers for them. Each title SHALL carry its kind, its title-page reference, title, subtitle, poster and rating. Each title SHALL also say whether a server the person uses has it (`GET /items/lookup`) and the state of the person's request for it.
- Movies and shows SHALL come from TMDB with the key built into the app. Without one, there SHALL be no movie rows but a short note, and show rows SHALL come from TVmaze's schedule.
- Music SHALL come from ListenBrainz and needs no key.
- A row whose provider fails SHALL be left out; the other rows SHALL stay.
- Provider answers SHALL be kept in memory for 6 hours.

#### Scenario: Movie rows
- **WHEN** a person opens Discover → Movies
- **THEN** they see Trending this week, Popular, Best rated, In cinemas now and Coming soon, in that order

#### Scenario: A title that is here
- **WHEN** a row lists a movie that one of the person's servers has
- **THEN** its tile says "In your library", and opening it shows the normal title page

#### Scenario: No TMDB key
- **WHEN** the app was built without a TMDB key
- **THEN** Movies shows a note, and Shows lists "Airing now" and "Season premieres" from TVmaze

#### Scenario: A provider down
- **WHEN** ListenBrainz's trending albums can't be reached
- **THEN** that row is left out and Top artists and Fresh releases still show

### Requirement: Genres
Movies and shows SHALL offer TMDB's genres as pills. Choosing one SHALL limit every row to that genre.

#### Scenario: Choosing a genre
- **WHEN** a person chooses "Comedy" on Discover → Movies
- **THEN** every row lists comedies

### Requirement: For you
Discover SHALL add "Because you watched X" rows with TMDB recommendations for up to three movies or shows the person watched lately on their servers (finished or in progress: the latest plays of their movie and show libraries). Titles already here SHALL be left out.

#### Scenario: Recommendations from one's own titles
- **WHEN** Rita is in the middle of "The Matrix"
- **THEN** her Movies page starts with "Because you watched The Matrix"

### Requirement: Kids profiles
For a person with an age limit, movie and show rows SHALL only list titles whose certification is at or below the age, and the not-here view SHALL not show other titles. Unrated titles SHALL be hidden. Music SHALL be unchanged.

#### Scenario: Age-filtered rows
- **WHEN** a 10-year-old's profile opens Discover → Movies
- **THEN** TMDB is asked for titles certified PG at most, and a PG-13 or unrated title isn't listed

### Requirement: Titles that aren't here
Opening a discovered title SHALL open its title page. When no server has it, the page SHALL show its details, fetched by the app: poster, backdrop, overview, genres, runtime, scores and cast, or an artist's albums as tiles (with "In your library" or "Requested" badges), with the cover of the artist's newest album as their picture, drawn with the same blocks as a library title (see `web-ui`). People who may ask SHALL see a "Request to add" button that opens a dialog whose button reads "Send my request" and sends `POST /requests` to a server that lets them ask; when several servers let them ask, they SHALL choose which one, and with one server they SHALL not be asked. For shows, the TVmaze id SHALL be found from the TheTVDB or IMDb id with TVmaze's lookup. A title already asked for on any of these servers SHALL show the request's state instead. People who may not ask SHALL see the details without the button. When a provider can't be reached (MusicBrainz busy past its retries, say), the page SHALL say its details can't be reached right now and offer "Try again", not that the title isn't available. The apps SHALL ask MusicBrainz (for searches, album and artist pages) through their signed-in server, `GET /musicbrainz`, which calls it with Lithium's User-Agent, at the pace it keeps for its own matching (one a second), tries a busy answer (`503`, `429`) again as it does for matching, and keeps each answer for six hours so that every device asking the same thing gets it at once. The server SHALL pass on only MusicBrainz's searches and lookups of release groups, releases and artists, to signed-in people. A server too old to offer it (it answers `404`) or no signed-in server SHALL make the app call MusicBrainz itself: paced at one a second, a busy answer tried again after 2, 4, 8 and 16 seconds, holding back the other calls meanwhile.

#### Scenario: Request from Discover
- **WHEN** a person opens an album from Discover that no server has, and requests it
- **THEN** the request is listed under Requests

#### Scenario: Show from TMDB
- **WHEN** a person requests the show `thetvdb-81189`
- **THEN** the request carries its TVmaze id, 169

#### Scenario: Choosing the server
- **WHEN** two of a person's servers let them ask, and they choose "Request to add"
- **THEN** the dialog asks which server to send it to; with one server it doesn't ask

#### Scenario: MusicBrainz busy
- **WHEN** MusicBrainz answers `503` to an album's page four times, then answers
- **THEN** the album shows; had it kept answering `503`, the page would say its details can't be reached, with "Try again"

#### Scenario: Through the server
- **WHEN** two devices signed in to the same server search for "A Perfect Circle" within an hour
- **THEN** the server asks MusicBrainz once, and the second device gets the answer without waiting for it

#### Scenario: Only MusicBrainz's reads
- **WHEN** a signed-in person asks the server for a MusicBrainz path other than a search or lookup of release groups, releases or artists
- **THEN** the server refuses it (`400`), and a person not signed in gets `401`

### Requirement: Trailers and previews
The not-here view SHALL offer a movie's or show's trailer from TMDB (a YouTube video) when there is one. It SHALL play in the app's own full-screen player: YouTube's IFrame Player API without YouTube's controls, driven by the app's player controls (play and pause, seeking, volume and mute, full screen, close) and keys (Space, ←, →, F, M, Esc). When it can't play, the player SHALL offer to watch it on YouTube. The desktop app's content policy SHALL allow YouTube's player script and frames. An album SHALL list its tracks from its iTunes album, each with that song's 30-second preview, when the iTunes Search API has an album of the same title by the same artist (titles compared in any script, without accents, " - EP", " - Single" or bracketed notes); otherwise its tracks SHALL come from MusicBrainz, without previews. Another album SHALL never be used. Previews SHALL play through the queue in the bar along the bottom, tagged "Preview": a track row plays the album's previews from it (or pauses the one playing), and the album offers Play previews, Shuffle previews, Play next and Add to queue.

#### Scenario: Album preview
- **WHEN** a person opens an album that isn't here and plays its second track
- **THEN** its preview plays in the bar, marked as a preview, and the next track's preview follows

#### Scenario: No match on iTunes
- **WHEN** iTunes has no album of that title by that artist
- **THEN** the album lists MusicBrainz's tracks without previews, not another album's

#### Scenario: Trailer
- **WHEN** a person chooses "Play trailer" on a movie
- **THEN** the trailer plays full screen with the app's controls, and Esc closes it

### Requirement: Show seasons and air dates
The not-here view of a show SHALL list its seasons and each season's episodes with air dates, and SHALL say when the next episode airs and when the next season premieres (or that it is announced). A show page in a library SHALL show the same next episode and next season line, looked up on TVmaze by its TheTVDB or IMDb id, and nothing when it is unknown or ended.

#### Scenario: Upcoming episode
- **WHEN** a person opens a show whose next episode airs on 12 January
- **THEN** the page says "Next episode" with its number, title and that date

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

### Requirement: Back navigation
Every page but Home SHALL have a Back control when there is a page to go back to. In the desktop app, the mouse's back and forward buttons SHALL go back and forward (caught natively on macOS, whose web view doesn't pass them to the page), and so SHALL ⌘[ and ⌘] on macOS and Alt+← and Alt+→ elsewhere, except while typing in a field.

#### Scenario: Back from a title
- **WHEN** a person opens a title from Discover and chooses Back
- **THEN** Discover shows again

#### Scenario: Mouse back button on macOS
- **WHEN** a person presses their mouse's back button in the desktop app on macOS
- **THEN** the app goes back one page
