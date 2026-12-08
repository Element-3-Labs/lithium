## ADDED Requirements

### Requirement: Apple TV title page matches the web's
A title page on Apple TV SHALL open at the web's address (`title/<ref>`) and show the web's header: the cover in the web's shape (poster, square, round for an artist, wide for an episode or video), the title, the watched pill, the facts, the score chips, the stream line, what airs next for a show, the tagline and the overview. Its actions SHALL be the web's, in the web's order and words: Play (or "Resume from …", or "Play S1 · E2" for a show or season), Play on…, From the start, Mark watched (or Mark all watched, Mark unwatched), Favorite, Later and "⋯". No server administration (fixing a match, refreshing metadata, ratings, monitoring, keeping a copy) SHALL appear. Focus SHALL start on Play.

#### Scenario: Marking a movie watched
- **WHEN** the person selects "Mark watched" on a movie
- **THEN** the page shows the Watched pill and the button reads "Mark unwatched"

#### Scenario: Favorite
- **WHEN** the person selects "Favorite"
- **THEN** the title joins their Favorites, the heart fills, and selecting it again takes it out

### Requirement: Apple TV title children match the web's
A show's seasons and an artist's albums SHALL show as the web's album grid, a season's episodes as rows with their number, thumbnail, title (opening the episode), watched check and Play, and an album's tracks as the web's track list with format and length. Cast & crew SHALL list who created, directed and wrote it and the actors' portraits, each opening the person's page. With "Advanced" on, the Details panel SHALL list the files, metadata, artwork, rating and provider ids.

#### Scenario: From a show to an episode
- **WHEN** the person opens a show, selects a season, then an episode's title
- **THEN** the season page lists its episodes and the episode's page opens

#### Scenario: From the cast to a person
- **WHEN** the person selects an actor under Cast & crew
- **THEN** the person's page opens with their titles on this server

### Requirement: Apple TV item menus
Holding select on a tile, an episode row or a track SHALL open the item's menu with the web's actions for it (play, resume, play from the beginning, mark watched, go to the season, show, album or artist, Favorites, Later, Add to playlist…), and the title page's "⋯" SHALL open the web's header menu. Menu goes back from a menu without acting.

#### Scenario: Long press on a tile
- **WHEN** the person holds select on a movie's tile on Home
- **THEN** a menu opens with Play, Mark watched, Add to Favorites, Save for later and Add to playlist…

### Requirement: Apple TV titles not here
A provider's title that no library has SHALL show its details from the providers with "Not in your libraries yet", and offer Request to add (with an optional message), the request's state once asked, and Stream now when a streaming library takes it.

#### Scenario: Requesting a show
- **WHEN** the person opens a show no library has and sends "Request to add"
- **THEN** the page says "Waiting for an answer" with "See your requests"

### Requirement: Apple TV Home lands on its first row
Opening Home with the remote SHALL focus the first tile of the first row, also when a later row loads first, until the person moves the focus.

#### Scenario: Rows loading out of order
- **WHEN** a library row loads before Continue watching
- **THEN** focus ends on Continue watching's first tile, with the stats line in view
