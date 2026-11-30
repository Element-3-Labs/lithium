## MODIFIED Requirements

### Requirement: Optional renaming
A library MAY enable "Rename imported files". The movie and episode templates then name imported files. Files already in the library SHALL never be renamed. The default episode template SHALL be `{show}/{season}/E{episode} {episode_title}`.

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
