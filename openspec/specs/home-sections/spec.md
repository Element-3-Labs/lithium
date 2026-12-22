# home-sections Specification

## Purpose
TBD - created by archiving change home-sections. Update Purpose after archive.

## Requirements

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

### Requirement: Activity sharing
Each account SHALL have "Show what I watch to others", on by default, settable in Settings → Account (`share_activity` in `PATCH /me`). When it is off, their plays SHALL still count in Top watched, but no badge SHALL show them. The photo of a person who shares and has watched something SHALL be loadable by anyone signed in to that server, so badges show it. Other people's photos SHALL stay visible only to the account itself, admins, and (for profiles on the shared device switcher) other local accounts.

#### Scenario: A plain user sees a badge photo
- **WHEN** a user who is not an admin opens Home and Top watched shows a sharing viewer's badge
- **THEN** the badge shows that viewer's photo, while the photo of someone who doesn't share answers 404

#### Scenario: Someone opts out
- **WHEN** a viewer turns sharing off
- **THEN** the title's viewer count stays the same and their avatar disappears from its badges

### Requirement: Home layout
Home SHALL show, in order:
- Continue watching;
- New episodes for you;
- Top watched (with badges, and no progress bar);
- Recently added;
- Rediscover;
- the library shelves, newest first.

Each section SHALL be one horizontal row showing the chosen number of titles (20 by default), with "Show all". On a Home section and on Continue watching it SHALL open the row's own page (`/home/<row>`: `available`, `continue`, `next`, `top`, `listened`, `recent`, `rediscover`), with the row's name as its title and the whole list in a grid that loads more titles as the person scrolls (40 per server at a time); Top watched's and Recently added's pages keep the kinds chosen for the row, with the same toggles. No Home row SHALL unfold in place. On a library shelf "Show all" SHALL open the library, on a playlist row the playlist, and on Coming this week the Calendar. An address that is no row SHALL say the list doesn't exist. Each row SHALL merge the same title from several servers into one entry: counts are added together, and badges are combined without repeating a name. Rows with nothing in them SHALL be hidden.

A "Home settings" button at the top right SHALL open a modal that switches each section and each library shelf on or off and sets the titles per row (10, 20, 30 or 50). These choices SHALL be remembered on the device. Everything SHALL be usable with a D-pad, and badges SHALL have a text equivalent ("Watched by Alex, Sam and 2 others").

#### Scenario: Turn a row off
- **WHEN** a person switches Top watched off in Home settings and reloads
- **THEN** Top watched stays hidden on that device only

#### Scenario: Same film on two servers
- **WHEN** a film was watched by Alex on one server and Sam on another
- **THEN** Top watched lists it once with both badges

#### Scenario: Show all
- **WHEN** a person chooses "Show all" on Recently added
- **THEN** `/home/recent` opens, titled "Recently added", with the recent titles in a grid, and more load as they scroll down; Back returns to Home

#### Scenario: Shorter rows
- **WHEN** a person sets "Titles per row" to 10
- **THEN** every section shows at most 10 titles before "Show all"

### Requirement: Now available
`GET /api/v1/home` SHALL include `available`: the caller's accepted requests whose title is now in a library they can see, newest first, until they dismiss them (`POST /api/v1/requests/{id}/seen`). Home SHALL show them first as "Now available", merged across servers. The row SHALL be on by default and can be turned off in Home settings. Opening such a title or choosing "Dismiss" SHALL dismiss it.

#### Scenario: Arrived
- **WHEN** a movie someone requested is imported into a library they can see
- **THEN** their Home shows it under "Now available" until they open it or dismiss the row

### Requirement: Playlist rows
A person SHALL be able to show any of their playlists (own or shared with them) as a row on Home, from the playlist's menu or Home settings. Each row SHALL hold the playlist's first titles they may see, in its order (a smart playlist's from its rules), and SHALL link to the playlist with "Show all". Empty playlists SHALL show no row. `GET /home` SHALL return these rows in a `playlists` section.

#### Scenario: Shown on Home
- **WHEN** someone chooses "Show on Home" for a playlist and opens Home
- **THEN** Home has a row with that playlist's name and its first titles
