## ADDED Requirements

### Requirement: The Logs page reads past days
The Logs page SHALL offer a day choice: "Live" (the recent lines, updated live, as before) or one of the days the server keeps on disk, newest first. A past day SHALL show that day's lines with the same filters, Copy and Download, and SHALL NOT update live.

#### Scenario: Reading yesterday
- **WHEN** an admin opens Logs and chooses yesterday
- **THEN** the page lists yesterday's lines from the server's file, and the level, area and word filters apply to them
