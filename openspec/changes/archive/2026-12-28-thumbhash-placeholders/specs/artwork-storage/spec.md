## ADDED Requirements

### Requirement: A ThumbHash of each picture
The server SHALL keep a ThumbHash of each item's poster and backdrop and give it as the `h` parameter (base64url, no padding) of that picture's URL. It SHALL be made with the pictures made ahead, or when the picture is first served if the server doesn't store it. A picture that changes SHALL lose its hash until the new one is made. A picture without a hash SHALL have no `h`.

#### Scenario: A film with a poster
- **WHEN** a film's poster was found and its sizes made
- **THEN** its `poster_url` has `h`, which decodes to a blurred copy of that poster

#### Scenario: The poster is replaced
- **WHEN** the poster file changes and is scanned
- **THEN** the old hash is no longer given, and the new poster's is once made

#### Scenario: An episode's frame
- **WHEN** an episode's frame is served for the first time
- **THEN** its `poster_url` has `h` from then on

#### Scenario: A library from before
- **WHEN** a server with libraries is updated
- **THEN** their stored pictures get their hashes in the background, with no scan
