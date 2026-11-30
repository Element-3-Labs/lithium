# local-media-info Specification

## Purpose
TBD - created by archiving change add-local-media-info. Update Purpose after archive.

## Requirements

### Requirement: Local artwork
During a scan, the server SHALL look for artwork next to the media using Kodi/Jellyfin names:
- **Movies:** `<name>-poster`, plus `poster`, `folder`, `cover` and `movie` when the movie has its own folder. Backdrops are `<name>-fanart`, `fanart`, `backdrop` and `background`.
- **Shows:** `poster`, `folder`, `fanart` and `backdrop`.
- **Seasons:** `seasonNN-poster`, or `poster`/`folder` in the season folder.
- **Episodes:** `<name>-thumb`.
- **Albums:** `cover`, `folder` and `front`, else the picture embedded in the first track.
- **Artists:** `artist`, `folder` and `fanart`.

Local artwork SHALL be served instead of provider artwork. Its URL SHALL change when the file changes.

#### Scenario: Movie with its own poster
- **WHEN** a movie folder contains `poster.jpg`
- **THEN** the item's poster is that file, and no provider poster is downloaded

#### Scenario: Embedded album art
- **WHEN** an album folder has no image, and its first track embeds a cover
- **THEN** the album's poster is that cover

### Requirement: NFO files
The server SHALL read Kodi-format `.nfo` files: `<name>.nfo` or `movie.nfo` for movies, `tvshow.nfo` for shows, `<name>.nfo` for episodes, `artist.nfo` in an artist's folder and `album.nfo` in an album's folder (with their MusicBrainz ids).

The ids an NFO holds SHALL be used to match the item exactly, without a title search. Its title, year, plot, tagline, runtime, genres, studios, certification, ratings and cast SHALL take precedence over provider data. A certification from an NFO SHALL never be replaced by a provider. Unreadable NFOs SHALL be ignored.

#### Scenario: tinyMediaManager NFO
- **WHEN** a movie has an NFO with TMDB id 568 and certification PG
- **THEN** it is matched to TMDB 568 without a search, and rated PG

#### Scenario: Album NFO
- **WHEN** an album folder has an `album.nfo` with a MusicBrainz release-group id
- **THEN** the album is matched to that release group without a search

### Requirement: Media folders are not modified
Reading local artwork and NFO files SHALL NOT create, change or delete any file in a library folder. The only exceptions are the library's own writing options (artwork storage, NFO writing) and saving a match an admin fixed or confirmed (see artwork-storage).

#### Scenario: Full run leaves folders untouched
- **WHEN** a library is scanned and its metadata fetched
- **THEN** every file in its folders is unchanged, and no file was added
