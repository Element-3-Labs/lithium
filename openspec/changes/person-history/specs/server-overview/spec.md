## ADDED Requirements

### Requirement: Each person's history
Each play SHALL record the device that reported it and how it played (as is, repackaged or converted). Admins SHALL be able to read one person's plays, newest first, 100 at a time, with title, show or album, time, seconds played, device and method, and the Overview's activity SHALL include the devices played on. The web UI SHALL link each top viewer, and each user on the Users page, to that person's history page.

#### Scenario: A play from a named device
- **WHEN** alex signs in as "Living room TV" and plays a film that the server sends as is
- **THEN** alex's history lists the film with "Living room TV" and "Played as is", and Top devices lists "Living room TV"

#### Scenario: Only admins read a history
- **WHEN** a user who isn't an admin asks for someone's history
- **THEN** the server answers 403
