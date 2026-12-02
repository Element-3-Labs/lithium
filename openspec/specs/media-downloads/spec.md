# media-downloads Specification

## Purpose
TBD - created by archiving change library-downloads. Update Purpose after archive.

## Requirements

### Requirement: Libraries allow downloads or not
A library SHALL have "Allow people to download media", on by default (also for libraries that existed before), set in the library dialog. A person SHALL be able to download a file only when the server allows downloads, their own permission allows it, and the file's library allows it; admins follow the same rule. Asking for a download link of an item in a library that doesn't allow downloads SHALL be refused with `403`. Items SHALL carry `can_download`, true when that rule lets the signed-in person download them, and the apps SHALL offer Download only for such items.

#### Scenario: A library opts out
- **WHEN** downloads are on for the server and for Sam, and the owner turns them off for the Movies library
- **THEN** Sam's movies say `can_download: false`, show no Download, and asking for a link answers `403`

#### Scenario: On by default
- **WHEN** an admin creates a library
- **THEN** its "Allow people to download media" option is on
