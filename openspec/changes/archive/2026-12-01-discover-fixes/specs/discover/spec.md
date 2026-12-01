## MODIFIED Requirements

### Requirement: Titles that aren't here
Opening a discovered title SHALL open its title page. When no server has it, the page SHALL show its details, fetched by the app: poster, backdrop, overview, genres, runtime, scores and cast, or an artist's albums, with the cover of the artist's newest album as their picture. People who may ask SHALL see a "Request to add" button that opens a dialog whose button reads "Send my request" and sends `POST /requests` to a server that lets them ask; when several servers let them ask, they SHALL choose which one, and with one server they SHALL not be asked. For shows, the TVmaze id SHALL be found from the TheTVDB or IMDb id with TVmaze's lookup. A title already asked for on any of these servers SHALL show the request's state instead. People who may not ask SHALL see the details without the button. When a provider can't be reached (MusicBrainz busy past its retries, say), the page SHALL say its details can't be reached right now and offer "Try again", not that the title isn't available. MusicBrainz calls SHALL be paced at one a second, and a busy answer (`503`) SHALL be tried again after 2, 4, 8 and 16 seconds, holding back the other calls meanwhile.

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

### Requirement: Trailers and previews
The not-here view SHALL offer a movie's or show's trailer from TMDB (a YouTube video) when there is one. It SHALL play in the app's own full-screen player: YouTube's IFrame Player API without YouTube's controls, driven by the app's player controls (play and pause, seeking, volume and mute, full screen, close) and keys (Space, ←, →, F, M, Esc). When it can't play, the player SHALL offer to watch it on YouTube. The desktop app's content policy SHALL allow YouTube's player script and frames. An album SHALL list its tracks from its iTunes album, each with that song's 30-second preview, when the iTunes Search API has an album of the same title by the same artist (titles compared in any script, without accents, " - EP", " - Single" or bracketed notes); otherwise its tracks SHALL come from MusicBrainz, without previews. Another album SHALL never be used. One preview SHALL play at a time.

#### Scenario: Album preview
- **WHEN** a person opens an album that isn't here and plays its second track
- **THEN** its preview plays, and playing another track stops it

#### Scenario: No match on iTunes
- **WHEN** iTunes has no album of that title by that artist
- **THEN** the album lists MusicBrainz's tracks without previews, not another album's

#### Scenario: Trailer
- **WHEN** a person chooses "Play trailer" on a movie
- **THEN** the trailer plays full screen with the app's controls, and Esc closes it

### Requirement: Back navigation
Every page but Home SHALL have a Back control when there is a page to go back to. In the desktop app, the mouse's back and forward buttons SHALL go back and forward (caught natively on macOS, whose web view doesn't pass them to the page), and so SHALL ⌘[ and ⌘] on macOS and Alt+← and Alt+→ elsewhere, except while typing in a field.

#### Scenario: Back from a title
- **WHEN** a person opens a title from Discover and chooses Back
- **THEN** Discover shows again

#### Scenario: Mouse back button on macOS
- **WHEN** a person presses their mouse's back button in the desktop app on macOS
- **THEN** the app goes back one page
