# Spec Delta

## MODIFIED Requirements

### Requirement: Library response
A library SHALL be returned with its id, name, kind, folders, creation time, whether a scan is running, the time of the last completed scan and the last scan error (if any). It SHALL also include statistics: the number of top-level items, the number of media files, their total size in bytes, the number of items whose metadata is pending or failed, and up to eight sample top-level items (id, title, poster URL when one exists; items with posters first) for card artwork.

#### Scenario: Scan status is visible
- **WHEN** a client reads a library right after creating it
- **THEN** the response shows whether a scan is running and, once done, the last scan time

#### Scenario: Card statistics
- **WHEN** a client lists libraries after a movie library with 3 movies was scanned
- **THEN** that library reports 3 items, its file count and total size, and its 3 items as samples with their titles
