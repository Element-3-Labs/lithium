## ADDED Requirements

### Requirement: A linked title's metadata comes from its server
A title that exists on this server only through a link SHALL take its info (title, year, overview,
ids, genres, tagline, runtime, studios, scores, air date, content rating, trailer) from the linked
server, and SHALL NOT be matched against a metadata provider here, with or without a provider key.
A sync that finds it updated on the linked server SHALL update it here, except the fields an admin
locked. A title that also has files on this server SHALL keep its own match.

#### Scenario: A server without a TMDB key
- **WHEN** a server with no TMDB key links a server whose movies are matched
- **THEN** the linked movies show their titles, years, summaries and genres, and none waits for a match

#### Scenario: A change on the linked server
- **WHEN** a linked movie's title is changed on its server, and its summary is locked here
- **THEN** the next sync shows the new title here and keeps the locked summary

#### Scenario: A title with files on both servers
- **WHEN** a movie has files here and is shared by a linked server
- **THEN** it keeps this server's own match and gets the linked server's file as another source

### Requirement: A linked title's artwork comes from its server
The poster and backdrop of a link-only title, and the images of its seasons and episodes, SHALL come
from the linked server's image endpoint over the link, whatever their source there, and SHALL be
stored here once fetched. When the linked server cannot be reached and nothing is stored, the image
SHALL be missing and fetched again on a later request.

#### Scenario: Artwork from the owner's own files
- **WHEN** a linked server's movie uses a poster from its owner's folder
- **THEN** that poster shows on the linking server

#### Scenario: The linked server is offline
- **WHEN** a poster not yet stored is asked for while the linked server is offline
- **THEN** the request finds no image, and a later request once it is back shows it
