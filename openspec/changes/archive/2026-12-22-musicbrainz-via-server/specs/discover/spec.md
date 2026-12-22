## MODIFIED Requirements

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

