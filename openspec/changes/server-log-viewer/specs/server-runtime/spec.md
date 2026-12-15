## ADDED Requirements

### Requirement: Recent logs in the app
The server SHALL keep its last 5,000 log lines from INFO up in memory, each with a number that counts up, its time, level, area (`target`), message and fields. Lines logged inside an HTTP request SHALL also carry the request's id, method and path. `GET /api/v1/server/logs` SHALL return them to owners and admins only, oldest first; with `after`, only the lines numbered after it. The web UI SHALL show them on a server's Logs page, newest first and updated live, filtered by level, area and words, with Copy and (in browsers) Download of the shown lines. The page's own reads SHALL NOT be listed.

#### Scenario: An admin reads new lines
- **WHEN** an admin reads the logs, the server logs a line, and the admin reads again with `after` set to the last number seen
- **THEN** the second read returns only the new line and those after it

#### Scenario: Others can't read them
- **WHEN** a signed-in user who isn't an admin, or someone signed out, asks for the logs
- **THEN** the server answers 403 or 401

#### Scenario: Filtering on the Logs page
- **WHEN** an admin chooses Errors, an area, or types words in the search
- **THEN** only the lines of that level, that area, or containing every word are listed, and Copy and Download take those lines
