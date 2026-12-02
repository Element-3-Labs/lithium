## ADDED Requirements

### Requirement: Naming tokens
Naming template tokens SHALL be named by whose value they are:
- **movies:** `movie.title`, `movie.year`;
- **shows:** `show.title`, `show.year`, `season.number`, `episode.number`, `episode.range`, `episode.title`;
- **music:** `artist.name`, `album.title`, `album.year`, `disc.number`, `track.number`, `track.title`;
- **every kind:** `release.quality`, `release.resolution`, `release.source`, `release.edition`, `ids.tmdb`, `ids.imdb`, `ids.tvdb`, `ids.tvmaze`, `ids.musicbrainz`.

A movie, episode or track template SHALL accept its own kind's tokens and the ones for every kind. A token of another kind SHALL be refused with the kind it belongs to.

Number tokens (season, episode, episode range, disc, track) SHALL take a digit count (`{track.number:3}`): two digits by default, one for a disc.

The older names (`{title}`, `{show}`, `{season}`, `{episode}`, `{episodes}`, `{episode_title}`, `{quality}`, `{resolution}`, `{source}`, `{edition}`, `{tmdb}`, `{imdb}`, `{tvdb}`, `{tvmaze}`) SHALL still read as their new ones. Saved templates SHALL be rewritten to the new names once.

#### Scenario: Another kind's token
- **WHEN** an admin saves the Tracks template `{artist.name}/{movie.title}`
- **THEN** the server responds `400`, saying `{movie.title}` is for movies

#### Scenario: Old names
- **WHEN** a library's saved episode template is `{show}/Season {season:1}/{episode_title}`
- **THEN** after the update it reads `{show.title}/Season {season.number:1}/{episode.title}`, and names files the same way

## MODIFIED Requirements

### Requirement: Optional renaming
A new library SHALL have "Rename downloaded files" on; an existing library keeps its own choice, and the option can be turned off. With it on, the movie, episode and track templates name imported files. Files already in the library SHALL never be renamed. The default templates SHALL be:
- **movies:** `{movie.title} ({movie.year})/{movie.title} ({movie.year}) - {release.quality}`;
- **episodes:** `{show.title}/{season.number}/E{episode.number} {episode.title}`;
- **tracks:** `{artist.name}/{album.title} ({album.year})/{track.number} {track.title}`.

A template MAY contain `/`. Each part before the last SHALL then be a folder below the library folder that holds the movie, show or album (else the library's first folder), and the last part SHALL be the file name. Each part SHALL be filled and cleaned on its own, and a folder part that is empty after filling SHALL be dropped.

Templates SHALL be refused when they:
- start with `/`, or contain `\`;
- have an empty, `.` or `..` part;
- have more than 5 parts;
- are longer than 200 characters.

#### Scenario: Default episode name
- **WHEN** renaming is on with the default naming, and `Breaking.Bad.S01E02.720p.HDTV.x264.mkv` is imported
- **THEN** it is saved as `<library folder>/Breaking Bad/01/E02 Cat's in the Bag.mkv`

#### Scenario: Plex-style name
- **WHEN** the episode template is `{show.title} - S{season.number}E{episode.number} - {episode.title} - {release.quality}` and `Breaking.Bad.S01E02.720p.HDTV.x264.mkv` is imported
- **THEN** it is saved as `Breaking Bad - S01E02 - Cat's in the Bag - HDTV 720p.mkv`

#### Scenario: Template with folders
- **WHEN** the episode template is `{show.title}/season {season.number}/{episode.number} - {episode.title}` and S01E02 of Breaking Bad is imported
- **THEN** it is saved as `<library folder>/Breaking Bad/season 01/02 - Cat's in the Bag.mkv`

#### Scenario: Unsafe template
- **WHEN** an admin saves the template `../{movie.title}`
- **THEN** the server responds `400`, and nothing is saved

#### Scenario: On for a new library
- **WHEN** an admin creates a library
- **THEN** its "Rename downloaded files" option is on

### Requirement: Album imports
A finished download for a wanted album SHALL import every audio file and its cover images into the album's existing folder, else `Artist/Album (Year)/` in the music library.
- **Renaming on:** each track SHALL be named by the Tracks template, its number, disc and title read from its tags, else its file name (`01 Title`, `1-02 - Title`), else its position.
- **Renaming off:** tracks keep their file names.
- **Covers** always keep their names.

After the rescan, the album SHALL be matched to the wanted release group. Lithium SHALL never overwrite a file. Album imports SHALL never remove older tracks, even with "replace upgrades" on.

#### Scenario: Album imported
- **WHEN** a linked album download with 12 FLAC tracks and `cover.jpg` finishes, in a library that doesn't rename
- **THEN** the tracks and the cover appear under `Sia/1000 Forms of Fear (2014)/`, and the wanted album becomes available

#### Scenario: Album renamed
- **WHEN** renaming is on and a download holds `1-01 - Chandelier.flac`, without tags
- **THEN** it is saved as `Sia/1000 Forms of Fear (2014)/01 Chandelier.flac`
