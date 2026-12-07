## ADDED Requirements

### Requirement: Settings and server pages on phones
Below 768 px wide, outside TV mode, Settings SHALL be a list of its sections, each opening as its own page. A server's administration SHALL offer only its status, requests and downloads; its other pages SHALL say they are made for a bigger screen and link back to the status. Wider windows SHALL be unchanged.

#### Scenario: A settings section on a phone
- **WHEN** someone taps Playback in the Settings list
- **THEN** the Playback settings open alone, and Back returns to the list

#### Scenario: Server settings on a phone
- **WHEN** an admin opens a server's "Name and access" settings on a phone
- **THEN** the page says it is made for a bigger screen, with a link to the server's status

#### Scenario: Requests on a phone
- **WHEN** an admin opens a server's Requests on a phone
- **THEN** the requests waiting show, with their answers
