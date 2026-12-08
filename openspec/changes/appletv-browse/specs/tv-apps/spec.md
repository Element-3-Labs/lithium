## ADDED Requirements

### Requirement: Apple TV Home matches the web's Home
The Apple TV Home SHALL show the web Home's rows in the web's order and with its labels: the collection stats line with "Home settings", a notice while the server isn't answering, Now available (with Dismiss), Continue watching, New episodes for you, Top watched and Top listened (with kind toggles and viewer avatars), Recently added (with kind toggles and "N new episodes" captions), the person's playlist rows, one row per library in the sidebar's order with "Show all N", and Rediscover. Rows SHALL be merged by the same shared functions as the web's. Home settings SHALL choose which rows show and how many titles each row holds, kept on the device.

#### Scenario: Hiding a row
- **WHEN** the person turns "Recently added" off in Home settings
- **THEN** Home no longer shows the Recently added row, also after the app restarts

#### Scenario: Show all
- **WHEN** the person selects "Show all" on a row such as Rediscover
- **THEN** the row becomes a grid of the section's titles, loading 40 more at a time up to the server's limit, and "Show less" folds it back

#### Scenario: Dismissing what arrived
- **WHEN** the person selects "Dismiss" on Now available
- **THEN** the row disappears and the server is told the titles were seen

### Requirement: Apple TV library page matches the web's
A library page on Apple TV SHALL show the library's name and count, Play and Shuffle for music and video libraries, and the web's toolbar: Sort, ascending/descending, Unwatched (not for music), Fresh only (movies and shows), Genre and a search field. The titles SHALL fill the web's `minmax(9.5rem, 1fr)` grid, with skeletons where a page isn't loaded yet, and a letter column SHALL jump to a group and focus its first title. The view SHALL be remembered per library on the device.

#### Scenario: Sorting and jumping
- **WHEN** the person sorts by title and selects "M" in the letter column
- **THEN** the grid scrolls to the first title starting with M and focuses it

#### Scenario: Filtering
- **WHEN** the person turns on "Unwatched"
- **THEN** the count reads "N found · Unwatched" and only unwatched titles are listed

### Requirement: Apple TV person page matches the web's
A person page on Apple TV SHALL show the person's photo (or initial), name, "In N titles on this server", and their Movies and Shows as grids, each tile captioned with the person's roles ("as Character", "Director · Writer").

#### Scenario: An actor
- **WHEN** an actor's page opens
- **THEN** it lists the titles they appear in on this server, each with "as" and their character
