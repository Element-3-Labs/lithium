## ADDED Requirements

### Requirement: Logs kept on disk for 14 days
The server SHALL write every log line from INFO up, with the same fields as the Logs page's lines, to one file per day in its data folder (`logs/lithium-YYYY-MM-DD.jsonl`, the server's local date), and SHALL delete the files older than 14 days. Writing SHALL never block a request: lines that can't be written in time are dropped. `GET /api/v1/server/logs/days` SHALL list the days kept with their sizes, and `GET /api/v1/server/logs?day=YYYY-MM-DD` SHALL return that day's lines from its file, oldest first, to owners and admins only.

#### Scenario: Yesterday's lines after the memory moved on
- **WHEN** an admin asks for yesterday's lines after the server logged more than 5,000 lines since
- **THEN** the server returns every line it logged yesterday, from its file

#### Scenario: Old days are deleted
- **WHEN** the server starts or a new day begins, and a log file is more than 14 days old
- **THEN** that file is deleted and the day is no longer listed

#### Scenario: Others can't read them
- **WHEN** someone who isn't an admin asks for the days or a day's lines
- **THEN** the server answers 403 or 401
