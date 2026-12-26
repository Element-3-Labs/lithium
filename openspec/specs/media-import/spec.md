# media-import Specification

## Purpose
TBD - created by archiving change add-import-rename. Update Purpose after archive.

## Requirements

### Requirement: Import finished downloads
When a download linked to a wanted entry finishes, Lithium SHALL import it into the entry's library:
- the largest video file for a movie;
- each video file matching a targeted episode for a show;
- matching subtitles in both cases.

Lithium SHALL hard-link files when possible and copy them otherwise. It SHALL never move or change the downloaded files.

After the import, Lithium SHALL index the folders the import touched (the new files', and those of older versions it removed), without scanning the rest of the library. It SHALL then match the new item by the wanted entry's provider id.

#### Scenario: Movie imported while seeding
- **WHEN** a linked movie download finishes
- **THEN** the video appears in the movies library under `Title (Year)/`, the download keeps seeding from the unchanged source, and the wanted movie becomes available

#### Scenario: Season pack
- **WHEN** a season pack with three episodes finishes
- **THEN** each episode is imported under `Show/Season 01/` and matched to its episode

### Requirement: Never overwrite
Import SHALL never overwrite an existing file. A file with the same name and size counts as already imported. Otherwise, a numbered suffix SHALL be added.

#### Scenario: Name taken
- **WHEN** the destination already holds a different file with the same name
- **THEN** the import is saved with a ` (2)` suffix, and the existing file is untouched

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

### Requirement: Safe upgrades
A new library SHALL have "Remove the older version after an upgrade" on; an existing library keeps its own choice, and the option can be turned off. With it on, Lithium SHALL delete an older file only if Lithium imported it and its size and modification time are unchanged (a file found already where a download goes is not one it imported); with it off, an upgrade SHALL be added next to the older file.

#### Scenario: On for a new library
- **WHEN** an admin creates a library
- **THEN** its "Remove the older version after an upgrade" option is on

#### Scenario: Owner's file kept
- **WHEN** an upgrade is imported for a movie whose older file the owner added
- **THEN** the older file stays, even with the option on

#### Scenario: The owner's file where a download goes
- **WHEN** a download is imported where the owner already has a file of the same name and size, then a better version is imported
- **THEN** the owner's file is kept

### Requirement: Import status
Downloads SHALL report when they were imported, or why the import failed. `POST /api/v1/downloads/{id}/import` SHALL retry a failed import.

#### Scenario: Retry
- **WHEN** an import failed because the library folder was not writable, and the owner fixes it and retries
- **THEN** the files are imported

### Requirement: Template preview
`POST /api/v1/settings/downloads/preview` SHALL return the paths the given movie and episode templates produce for a fixed sample movie and episode, or `400` for an invalid template.

#### Scenario: Preview while typing
- **WHEN** an admin types `{show}/Season {season}/{show} S{season}E{episode}`
- **THEN** the preview shows `Breaking Bad/Season 01/Breaking Bad S01E02.mkv`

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

### Requirement: Album imports
A finished download for a wanted album SHALL import every audio file and its cover images into the album's existing folder, else `Artist/Album (Year)/` in the music library, keeping the file names. After the rescan, the album SHALL be matched to the wanted release group. Lithium SHALL never overwrite a file. Album imports SHALL never remove older tracks, even with "replace upgrades" on.

#### Scenario: Album imported
- **WHEN** a linked album download with 12 FLAC tracks and `cover.jpg` finishes
- **THEN** the tracks and the cover appear under `Sia/1000 Forms of Fear (2014)/`, and the wanted album becomes available

### Requirement: Media uploaded by an admin
Admins SHALL be able to upload files into a movie, show, music or home video library that has a folder. One import SHALL be one title: a movie or a video, a show's episodes, or an album's tracks, with their subtitles, lyrics and covers. The upload SHALL come in pieces, each at the byte the file has reached, so that it goes on after a cut or a restart; uploads nobody goes on with for 7 days SHALL be deleted. Files the library can't hold, more bytes than announced, and uploads that don't fit on the disk SHALL be refused.

#### Scenario: An upload is cut
- **WHEN** the connection drops in the middle of a file
- **THEN** what arrived is kept, and the upload goes on from there

#### Scenario: A piece at the wrong place
- **WHEN** a piece is sent at another byte than the file has reached
- **THEN** the server answers 409 with the bytes received and changes nothing

#### Scenario: Not an admin
- **WHEN** a user who isn't an admin starts an import
- **THEN** the server answers 403

### Requirement: Uploaded media filed as what it is
An import SHALL be finished by matching it to its provider's title, by joining it to a show or an album of the library, or by describing it by hand. Its files SHALL be named with the library's naming and never overwrite a file. A title described by hand SHALL be kept beside the media in an NFO and a poster, unless the folder has its own; an album's tags SHALL be written in the server's copy. A title by hand that the library would take for one it has SHALL be refused.

#### Scenario: A documentary TMDB doesn't have
- **WHEN** an admin imports a video with a title, a year, a summary and a poster
- **THEN** the library has the title with that info, and its folder holds the video, an NFO and the poster

#### Scenario: A film on TMDB
- **WHEN** an admin imports a video and chooses its film on TMDB
- **THEN** the title is that film, whatever the file's name

#### Scenario: More episodes of a show
- **WHEN** an admin imports episodes into a show the library has
- **THEN** they are filed in that show's folder

#### Scenario: An album without tags
- **WHEN** an admin imports tracks without tags and names the album, its artist and the tracks
- **THEN** the library has that album, and its files carry those tags
