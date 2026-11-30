## MODIFIED Requirements

### Requirement: NFO writing
When a library's `write_nfo` is on, the server SHALL write Kodi-format NFO files for movies, shows and episodes where none exists, and keep them updated. When it is turned off, the NFO files it wrote SHALL be removed, except the small ones holding a match an admin fixed or confirmed.

#### Scenario: Existing NFO kept
- **WHEN** NFO writing is turned on, and a movie already has an NFO
- **THEN** that NFO is left as it is

### Requirement: Only Lithium's own files are changed
The server SHALL record every file it writes into a media folder, with its hash. It SHALL modify or remove only recorded files whose content is unchanged. Files it did not write, or that the owner edited, SHALL never be modified or removed, with one exception: when an admin fixes or confirms a match, the id elements of the item's own NFO (`<uniqueid>`, `<tmdbid>`, `<imdbid>`, `<id>`, MusicBrainz ids) SHALL be replaced with the chosen ids. Every other byte of that file SHALL stay as it was, and a file that is not readable NFO XML SHALL be left alone.

#### Scenario: Owner edited a written poster
- **WHEN** the owner replaced a `poster.jpg` Lithium wrote, and the library switches back to `cache`
- **THEN** the owner's `poster.jpg` stays, and is used as local artwork

#### Scenario: Fixing a title with the owner's NFO
- **WHEN** an admin fixes a movie whose own NFO holds a wrong TMDB id and a hand-written plot
- **THEN** the NFO's ids become the chosen ones and its plot and every other line are unchanged
