## ADDED Requirements

### Requirement: Share folders are scanned over the network
A library folder on a network share SHALL be scanned through the server's own connection to the share, with the same rules as a local folder:
- quick and deep scans;
- folder dates recorded so a quick scan only lists changed folders;
- unavailable folders are never emptied, and offline folders are retried.

Files, artwork, info files and subtitles next to the media SHALL be recognized the same way.

When the share supports change notifications, changes made through SMB SHALL reach the library within about 10 seconds, with no full scan. Notifications that stop or are refused SHALL fall back to the 5-minute quick scans that every network share gets.

#### Scenario: Album copied onto the share from a laptop
- **WHEN** someone copies an album into a music share folder from another computer
- **THEN** the album appears in the library within about 10 seconds

#### Scenario: Change made on the NAS itself
- **WHEN** a file is added to the share by a program running on the NAS, and no notification arrives
- **THEN** the file appears in the library after the next quick scan, within about 5 minutes
