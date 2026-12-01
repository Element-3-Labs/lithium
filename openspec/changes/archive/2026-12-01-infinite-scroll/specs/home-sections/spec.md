## MODIFIED Requirements

### Requirement: Home rows from every server
`GET /api/v1/home?sections=top,recent,next,rediscover` SHALL return, for any signed-in person, only the rows asked for (all when omitted), with only titles they may see (library access and age limit). It returns at most `limit` titles per row (1–100, default 20), after skipping the first `offset` titles of each row (0–900, default 0; more SHALL be refused with `400`):
- **`top`:** titles played in the last 30 days by anyone on the server, episodes counted under their show, ranked by number of viewers, then plays. Each title has its play and viewer counts, and up to 5 badges (name and avatar) of viewers who share what they watch.
- **`recent`:** movies, shows and videos by their newest addition, a show by its newest episode, with the number of episodes added in the last 14 days to a show that was already there.
- **`next`:** for each show the person watched in the last 90 days, the episode after the furthest one they watched (rewatching an earlier episode doesn't move them back), when it exists and hasn't been started. Shows come most recently watched first.
- **`rediscover`:** movies and shows the person never started, with a score of at least 70% of its scale, in an order that is stable for a day and different the next day.

#### Scenario: Several people watch a show
- **WHEN** three people played episodes of a show and one person played a film twice in the last 30 days
- **THEN** Top watched lists the show first with 3 viewers, then the film with 2 plays

#### Scenario: Next episode
- **WHEN** a person watched S01E01 and S01E02 and hasn't started S01E03
- **THEN** New episodes for you lists the show with S01E03; once S01E03 is started it leaves that row

#### Scenario: Rewatching an early episode
- **WHEN** a person watched up to S01E05 and then rewatched S01E01
- **THEN** New episodes for you still lists the show, with S01E06

#### Scenario: A new day
- **WHEN** a person opens Home on two consecutive days
- **THEN** Rediscover shows the titles in a different order, and the same order all day

#### Scenario: A longer row
- **WHEN** a client asks for `sections=recent&limit=50`
- **THEN** Recently added has up to 50 titles and the other rows are empty

#### Scenario: No access
- **WHEN** a person cannot see the shows library
- **THEN** none of their rows include titles from it

#### Scenario: The next page
- **WHEN** a client asks for `sections=recent&limit=2`, then `sections=recent&limit=2&offset=2`
- **THEN** the second answer continues the first, without repeating a title

### Requirement: Home layout
Home SHALL show, in order:
- Continue watching;
- New episodes for you;
- Top watched (with badges, and no progress bar);
- Recently added;
- Rediscover;
- the library shelves, newest first.

Each section SHALL be one horizontal row showing the chosen number of titles (20 by default), with "Show all". On a Home section it SHALL expand the row into a grid that loads more titles as the person scrolls (40 per server at a time); on a library shelf it SHALL open the library. Each row SHALL merge the same title from several servers into one entry: counts are added together, and badges are combined without repeating a name. Rows with nothing in them SHALL be hidden.

A "Home settings" button at the top right SHALL open a modal that switches each section and each library shelf on or off and sets the titles per row (10, 20, 30 or 50). These choices SHALL be remembered on the device. Everything SHALL be usable with a D-pad, and badges SHALL have a text equivalent ("Watched by Alex, Sam and 2 others").

#### Scenario: Turn a row off
- **WHEN** a person switches Top watched off in Home settings and reloads
- **THEN** Top watched stays hidden on that device only

#### Scenario: Same film on two servers
- **WHEN** a film was watched by Alex on one server and Sam on another
- **THEN** Top watched lists it once with both badges

#### Scenario: Show all
- **WHEN** a person chooses "Show all" on Recently added
- **THEN** the row becomes a grid of recent titles, and more load as they scroll down

#### Scenario: Shorter rows
- **WHEN** a person sets "Titles per row" to 10
- **THEN** every section shows at most 10 titles before "Show all"
