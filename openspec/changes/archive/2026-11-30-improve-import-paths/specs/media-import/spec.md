## MODIFIED Requirements

### Requirement: Optional renaming
A library MAY enable "Rename imported files". The movie and episode templates then name imported files. Files already in the library SHALL never be renamed.

A template MAY contain `/`. Each part before the last SHALL then be a folder below the library folder that holds the movie or show (else the library's first folder), and the last part SHALL be the file name. Each part SHALL be filled and cleaned on its own, and a folder part that is empty after filling SHALL be dropped.

Templates SHALL be refused when they:
- start with `/`, or contain `\`;
- have an empty, `.` or `..` part;
- have more than 5 parts;
- are longer than 200 characters.

#### Scenario: Plex-style name
- **WHEN** renaming is on and `Breaking.Bad.S01E02.720p.HDTV.x264.mkv` is imported
- **THEN** it is saved as `Breaking Bad - S01E02 - Cat's in the Bag - HDTV 720p.mkv`

#### Scenario: Template with folders
- **WHEN** the episode template is `{show}/season {season}/{episode} - {episode_title}` and S01E02 of Breaking Bad is imported
- **THEN** it is saved as `<library folder>/Breaking Bad/season 01/02 - Cat's in the Bag.mkv`

#### Scenario: Unsafe template
- **WHEN** an admin saves the template `../{title}`
- **THEN** the server responds `400`, and nothing is saved

## ADDED Requirements

### Requirement: Template preview
`POST /api/v1/settings/downloads/preview` SHALL return the paths the given movie and episode templates produce for a fixed sample movie and episode, or `400` for an invalid template.

#### Scenario: Preview while typing
- **WHEN** an admin types `{show}/Season {season}/{show} S{season}E{episode}`
- **THEN** the preview shows `Breaking Bad/Season 01/Breaking Bad S01E02.mkv`
