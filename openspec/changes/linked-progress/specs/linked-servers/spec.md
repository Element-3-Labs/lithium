## ADDED Requirements

### Requirement: Copying from a linked server shows its progress
Copying a linked server's catalog SHALL be a job named after that server, listed with the server's
other jobs, that an admin can pause and cancel. While it runs, each library it fills SHALL tell how
many posters are left and from which server. A check that finds nothing to copy SHALL start no job.
Open library pages SHALL show the copied info and posters without being reloaded by hand.

#### Scenario: A library is linked
- **WHEN** an admin places a linked server's library in one of theirs
- **THEN** a pill shows "Copying from" that server, and the library's tooltip counts the posters left

#### Scenario: Nothing changed
- **WHEN** the minute's check finds the linked server unchanged
- **THEN** no job starts

### Requirement: Linked posters are fetched ahead
After a copy, the server SHALL fetch and store every missing poster of the titles, seasons and videos
that take their info from the link, a few at a time, without a page asking for them, except in
libraries set to store no artwork. When the linked server cannot be reached the job SHALL end as
incomplete, and resume once it is back.

#### Scenario: Posters arrive by themselves
- **WHEN** a linked library is copied and nobody opens it
- **THEN** its posters are stored on this server

### Requirement: A movie here without a TMDB key takes the linked info
A movie with files on this server, not matched here, with no NFO, SHALL take the info and artwork of a
linked server that shares it while this server has no TMDB key. It SHALL go back to this server's own
matching when a TMDB key is saved or the link is removed.

#### Scenario: On both servers, no key
- **WHEN** a movie has a file here and on a linked server, and this server has no TMDB key
- **THEN** it shows the linked server's info and poster, and does not wait for a key

#### Scenario: A key is added
- **WHEN** an admin then saves a TMDB key
- **THEN** the movie is matched here
