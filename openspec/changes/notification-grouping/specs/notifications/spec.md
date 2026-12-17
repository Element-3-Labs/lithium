## MODIFIED Requirements

### Requirement: New titles are told once their details are in
New-media notices ("N new in <library>", new episodes, new albums) SHALL be sent once no scan of their library has found anything for 10 minutes, and the new movies, shows and albums have left metadata matching or 30 minutes have passed; and at most 6 hours after the first scan that found them. Scans of the same library in that time SHALL make one notice. Episodes of a show or season told as new in that notice SHALL NOT be told again as new episodes. A server channel SHALL NOT get "Now available" for a title that its library's coming notice announces.

#### Scenario: Waiting for details
- **WHEN** a scan adds a movie whose details are still being fetched
- **THEN** nothing is sent until its details are in, or 30 minutes have passed

#### Scenario: A show arriving in parts
- **WHEN** a requested show's episodes arrive in several downloads, each a few minutes apart
- **THEN** the server's channels get one "1 new in <library>" naming the show, 10 minutes after the last part, with no "new episodes" and no "Now available" for it
- **AND** the person who asked still gets "Request available"

#### Scenario: A library that keeps receiving
- **WHEN** new files keep arriving in a library for more than 6 hours
- **THEN** what has arrived is told after 6 hours, and what comes later in its own notice

#### Scenario: New episodes of a show already there
- **WHEN** new episodes of an existing season arrive
- **THEN** they are told as new episodes, as before
