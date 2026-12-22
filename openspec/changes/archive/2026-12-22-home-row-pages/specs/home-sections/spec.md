## MODIFIED Requirements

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
