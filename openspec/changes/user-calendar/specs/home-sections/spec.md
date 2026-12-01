## MODIFIED Requirements

### Requirement: Home layout
Home SHALL start with one line summing up the person's libraries on every server: how many movies, shows, artists and videos (numbers in bold, empty kinds left out) and their total size. It SHALL sit beside the "Home settings" button.

Home SHALL then show, in order:
- Continue watching;
- New episodes for you;
- Coming this week: the next 7 days of the Calendar with Only my libraries on, as poster tiles with the day ("Thu · S02E01 · Title"), with "Show all" opening Calendar;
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

#### Scenario: Collection summary
- **WHEN** a person can see one server with 1,204 movies and 87 shows and another with 3 more movies
- **THEN** the top of Home reads "1,207 movies · 87 shows" followed by their total size

#### Scenario: Coming this week
- **WHEN** a show from the person's library has an episode airing in two days
- **THEN** Home's Coming this week row shows it, and Show all opens Calendar
