## ADDED Requirements

### Requirement: Asking for an artist
People who may ask SHALL search artists (MusicBrainz) through `GET /api/v1/requests/search?kind=artist` and ask for one with `POST /api/v1/requests` (`kind: artist`, its MusicBrainz id), as for a title. An artist already followed SHALL be accepted at once; for `auto` and admins, the artist SHALL be followed in the first Music library at once, for all their albums. Accepting an artist SHALL follow them in the chosen Music library, for `all` their albums (the default) or the `future` ones; any other choice SHALL answer `400`.

#### Scenario: An artist asked for and accepted
- **WHEN** a person allowed to ask requests the artist Sia, and an admin accepts it for new albums only
- **THEN** the request waits as pending until then, and once accepted Sia is followed in the Music library with `future`, and the request reads `accepted`

#### Scenario: Already followed
- **WHEN** a person asks for an artist the server already follows
- **THEN** the request is accepted at once

#### Scenario: Unknown artist
- **WHEN** a person asks for an id MusicBrainz doesn't know as an artist
- **THEN** the server answers `400` and nothing is stored
