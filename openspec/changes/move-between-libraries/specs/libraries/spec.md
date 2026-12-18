## ADDED Requirements

### Requirement: Admins move titles between libraries
An admin SHALL be able to move movies, shows (with their seasons and episodes) and albums to another folder library of the same kind, one or several at once. The title's files SHALL go to a folder of that library under the same relative path, names kept: its own folder whole, or, when it shares a folder with other titles, its files and those named after them. A file SHALL never be overwritten. The title SHALL keep its id, and with it its watched state, history, favorites and playlists. A title that can't move SHALL stay where it was, with the reason given.

#### Scenario: A movie keeps its watched state
- **WHEN** an admin moves the watched movie Heat from Movies to Kids
- **THEN** its folder is in Kids' folder, Heat is listed in Kids and not in Movies, and it is still watched

#### Scenario: A show moves whole
- **WHEN** an admin moves a show with two seasons
- **THEN** its folder, both seasons and its artwork go to the other library

#### Scenario: An album joins its artist there
- **WHEN** an admin moves Discovery to a music library that already has Daft Punk
- **THEN** Discovery is listed under that Daft Punk

#### Scenario: Loose files take their subtitles
- **WHEN** Heat (1995).mkv and Heat (1995).en.srt lie in a library's root next to other films
- **THEN** moving Heat moves those two files only

#### Scenario: A different kind isn't offered
- **WHEN** an admin moves a movie
- **THEN** only other movies libraries are offered, and the server refuses any other kind

#### Scenario: The title is already there
- **WHEN** the target library already has that title, or a folder of its name
- **THEN** it stays where it was and the admin is told why
