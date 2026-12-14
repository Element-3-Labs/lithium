## ADDED Requirements

### Requirement: A linked title's artwork
A title copied from a linked server SHALL show that server's poster and backdrop until this server has
artwork of its own for it, with no match of its own needed. Only https images of the metadata providers'
image hosts SHALL be taken from a linked server.

#### Scenario: A server without a TMDB key
- **WHEN** a server with no TMDB key links a server whose movies are matched
- **THEN** the linked movies show their posters there
