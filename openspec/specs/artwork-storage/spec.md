# artwork-storage Specification

## Purpose
TBD - created by archiving change add-artwork-storage. Update Purpose after archive.

## Requirements

### Requirement: Artwork storage per library
Each library SHALL have an artwork storage mode:
- `cache` (default): downloaded artwork is kept in the server's data folder.
- `media`: it is written next to the media under Kodi/Jellyfin names, only where no file exists.
- `none`: it is fetched from the provider when shown and kept only in a bounded memory cache.

Changing the mode SHALL move existing artwork to match, in the background, with progress reported. Choosing `media` SHALL fail with `400` when a library folder is not writable.

#### Scenario: Move artwork next to the media
- **WHEN** an admin switches a library from `cache` to `media`
- **THEN** each title's poster is written next to it (unless a poster file is already there), and the server copies are removed

### Requirement: Artwork compression
For `cache` and `media`, downloaded artwork SHALL be stored as JPEG:
- at the library's quality (40 to 100, default 85);
- at most 1000 px wide for posters and covers, 1920 px for backdrops, 960 px for thumbs.

Admins MAY choose to keep originals. Changing the quality SHALL re-download and re-encode stored artwork. Artwork found in the owner's folders SHALL never be recompressed or modified.

#### Scenario: Large poster is compressed
- **WHEN** a provider poster of 2000×3000 px is stored at quality 85
- **THEN** the stored file is a JPEG of at most 1000 px wide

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

### Requirement: A ThumbHash of each picture
The server SHALL keep a ThumbHash of each item's poster and backdrop and give it as the `h` parameter (base64url, no padding) of that picture's URL. It SHALL be made with the pictures made ahead, or when the picture is first served if the server doesn't store it. A picture that changes SHALL lose its hash until the new one is made. A picture without a hash SHALL have no `h`.

#### Scenario: A film with a poster
- **WHEN** a film's poster was found and its sizes made
- **THEN** its `poster_url` has `h`, which decodes to a blurred copy of that poster

#### Scenario: The poster is replaced
- **WHEN** the poster file changes and is scanned
- **THEN** the old hash is no longer given, and the new poster's is once made

#### Scenario: An episode's frame
- **WHEN** an episode's frame is served for the first time
- **THEN** its `poster_url` has `h` from then on

#### Scenario: A library from before
- **WHEN** a server with libraries is updated
- **THEN** their stored pictures get their hashes in the background, with no scan
