## ADDED Requirements

### Requirement: Rescan Plex after a download
After a download is imported, Lithium SHALL ask the server's Plex connection (the admins' one, not a person's own Plex) to rescan each folder the import touched: the folders of the imported files and of files an upgrade replaced, each folder once. A folder inside a folder of one of Plex's libraries SHALL be scanned alone in that library. When no Plex library folder holds it, Lithium SHALL rescan in full every Plex library of the same kind (movies for a movie, shows for an episode, music for an album). The Plex connection SHALL have the option "Rescan Plex after each download", on by default and on for connections made before it existed. Turned off, nothing SHALL be sent to Plex. The rescan SHALL NOT delay or fail the import: when Plex refuses or can't be reached, the import SHALL be recorded as successful and the reason SHALL be logged.

#### Scenario: Plex sees the same folders
- **WHEN** a movie is imported into `/media/Movies/The Matrix (1999)` and Plex's Movies library has the folder `/media/Movies`
- **THEN** Plex is asked to scan `/media/Movies/The Matrix (1999)` in its Movies library, and no other library

#### Scenario: Plex sees other paths
- **WHEN** an episode is imported and no Plex library folder holds its folder
- **THEN** every Plex library of shows is rescanned in full, and the movie and music libraries aren't

#### Scenario: An upgrade
- **WHEN** a better release replaces a movie's file in another folder
- **THEN** Plex is asked to scan both the new file's folder and the replaced file's folder

#### Scenario: Option off
- **WHEN** an admin turns off "Rescan Plex after each download" on the Plex card and a download is imported
- **THEN** Plex receives no rescan request

#### Scenario: Plex is down
- **WHEN** a download is imported and Plex can't be reached
- **THEN** the download shows as imported with no import error, and the server log says why Plex wasn't rescanned

#### Scenario: A person's own Plex
- **WHEN** a person connected their own Plex from Watch history, and a download is imported
- **THEN** their Plex receives no rescan request
