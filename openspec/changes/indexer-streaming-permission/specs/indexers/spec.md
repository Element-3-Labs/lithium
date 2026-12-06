## ADDED Requirements

### Requirement: Indexer streaming permission
Each indexer SHALL have an "Allow streaming" setting (`allow_streaming` on create, update and read). A new feed SHALL allow streaming unless the request says otherwise. A new site SHALL allow streaming unless its definition's `type` is `private`. Existing private sites SHALL stop allowing streaming when the server is upgraded.

Streaming libraries SHALL search only enabled indexers that allow streaming. A streaming library SHALL be refused with `400` when no enabled indexer allows streaming. When an indexer stops allowing streaming, every title whose kept release came from it SHALL be checked again at once, on the indexers that still allow streaming.

#### Scenario: A private site starts without streaming
- **WHEN** an admin adds a site whose definition says `type: private`
- **THEN** the site is saved with `allow_streaming` false

#### Scenario: A feed starts with streaming
- **WHEN** an admin adds a Torznab feed without `allow_streaming`
- **THEN** the feed is saved with `allow_streaming` true

#### Scenario: Streaming is turned off
- **WHEN** a streaming movie is available only from feed "B", and the admin turns off "Allow streaming" on "B"
- **THEN** the movie is checked again without "B", and becomes unavailable
