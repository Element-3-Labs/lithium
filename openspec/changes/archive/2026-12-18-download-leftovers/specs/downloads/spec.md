## ADDED Requirements

### Requirement: Leftover files
A file in the downloads folder SHALL count as a leftover when it is no file of a torrent in the engine and doesn't lie under the name of any download in the list whose files are still there. While the engine isn't running, nothing counts as a leftover.

A leftover that is a library file Lithium imported (the same file, or one of the same size and content on a local disk) SHALL be deleted by the periodic check. `GET /api/v1/downloads/leftovers` SHALL list the other leftovers (path below the downloads folder, size) to admins; `DELETE /api/v1/downloads/leftovers` SHALL delete those of the paths given that are leftovers, and no other file, then remove the folders it left empty.

#### Scenario: A leftover in a library
- **WHEN** a download was removed keeping its files, and one of them is an identical copy of a file it was imported as
- **THEN** the periodic check deletes it from the downloads folder

#### Scenario: An unknown leftover
- **WHEN** a file in the downloads folder belongs to no download and to no library
- **THEN** it is listed by `GET /downloads/leftovers`, and only deleted when an admin deletes it

#### Scenario: Not a leftover
- **WHEN** an admin asks to delete the file of a download still in the list, or a path outside the downloads folder
- **THEN** nothing is deleted
