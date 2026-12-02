## MODIFIED Requirements

### Requirement: Optional renaming
A new library SHALL have "Rename downloaded files" on; an existing library keeps its own choice, and the option can be turned off. With it on, the movie and episode templates name imported files. Files already in the library SHALL never be renamed. The default episode template SHALL be `{show}/{season}/E{episode} {episode_title}`.

A template MAY contain `/`. Each part before the last SHALL then be a folder below the library folder that holds the movie or show (else the library's first folder), and the last part SHALL be the file name. Each part SHALL be filled and cleaned on its own, and a folder part that is empty after filling SHALL be dropped.

Templates SHALL be refused when they:
- start with `/`, or contain `\`;
- have an empty, `.` or `..` part;
- have more than 5 parts;
- are longer than 200 characters.

#### Scenario: Default episode name
- **WHEN** renaming is on with the default naming, and `Breaking.Bad.S01E02.720p.HDTV.x264.mkv` is imported
- **THEN** it is saved as `<library folder>/Breaking Bad/01/E02 Cat's in the Bag.mkv`

#### Scenario: Plex-style name
- **WHEN** the episode template is `{show} - S{season}E{episode} - {episode_title} - {quality}` and `Breaking.Bad.S01E02.720p.HDTV.x264.mkv` is imported
- **THEN** it is saved as `Breaking Bad - S01E02 - Cat's in the Bag - HDTV 720p.mkv`

#### Scenario: Template with folders
- **WHEN** the episode template is `{show}/season {season}/{episode} - {episode_title}` and S01E02 of Breaking Bad is imported
- **THEN** it is saved as `<library folder>/Breaking Bad/season 01/02 - Cat's in the Bag.mkv`

#### Scenario: Unsafe template
- **WHEN** an admin saves the template `../{title}`
- **THEN** the server responds `400`, and nothing is saved

#### Scenario: On for a new library
- **WHEN** an admin creates a library
- **THEN** its "Rename downloaded files" option is on

### Requirement: Library naming
Libraries SHALL use the server's movie and episode templates; the library dialog SHALL show them with a link to change them, and SHALL NOT offer a library its own. Saving a library from the dialog SHALL clear templates a library had of its own.

Templates SHALL support:
- the tokens `{title}`, `{show}`, `{year}`, `{season}`, `{episode}`, `{episodes}`, `{episode_title}`, `{quality}`, `{resolution}`, `{source}`, `{edition}`, `{tmdb}`, `{imdb}`, `{tvdb}` and `{tvmaze}`;
- the number of digits, as in `{season:1}`;
- optional sections in `[ ]`, kept only when every token inside has a value;
- the literals `{{`, `}}`, `[[` and `]]`.

Unknown tokens and unbalanced braces or brackets SHALL be refused.

The template preview SHALL say whether Lithium would recognise the sample movie or episode at the resulting path.

#### Scenario: Library layout
- **WHEN** a shows library's episode template is `{show}/{season}/E{episode} {episode_title}` and S01E02 of Breaking Bad is imported
- **THEN** it is saved as `Breaking Bad/01/E02 Cat's in the Bag.mkv`, and the scan matches it

#### Scenario: Optional parts and id hints
- **WHEN** the movie template is `{title}[ ({year})] {{tmdb-{tmdb}}}`
- **THEN** Dune (2021) is named `Dune (2021) {tmdb-438631}`

#### Scenario: Unrecognised layout
- **WHEN** an admin previews the episode template `{show}/{episode_title}`
- **THEN** the preview warns that Lithium wouldn't recognise the episode

### Requirement: Safe upgrades
A new library SHALL have "Remove the older version after an upgrade" on; an existing library keeps its own choice, and the option can be turned off. With it on, Lithium SHALL delete an older file only if Lithium imported it and its size and modification time are unchanged; with it off, an upgrade SHALL be added next to the older file.

#### Scenario: On for a new library
- **WHEN** an admin creates a library
- **THEN** its "Remove the older version after an upgrade" option is on

#### Scenario: Owner's file kept
- **WHEN** an upgrade is imported for a movie whose older file the owner added
- **THEN** the older file stays, even with the option on
