## ADDED Requirements

### Requirement: Import media dialog
In the desktop app and in a browser on a computer, admins SHALL be able to open "Import media" from a server's Libraries page, a library's card, a library's page, or by dropping videos or music on the window. The upload SHALL start as soon as the files are chosen and go on with the dialog closed, with its progress shown in a pill that reopens it. Fields SHALL be filled in from the file names, or from an album's tags. Everything SHALL be usable from the keyboard.

#### Scenario: Several movies at once
- **WHEN** an admin chooses three videos for a movie library
- **THEN** the dialog asks what each is, one after the other, while they upload

#### Scenario: The window is closed during an upload
- **WHEN** a person closes the window while a file is uploading
- **THEN** they are asked first

#### Scenario: No TMDB key
- **WHEN** the server has no TMDB key
- **THEN** the dialog links to where it is set, and movies can still be described by hand
