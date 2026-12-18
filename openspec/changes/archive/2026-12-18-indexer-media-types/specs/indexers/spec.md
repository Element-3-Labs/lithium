# Spec Delta

## ADDED Requirements

### Requirement: Indexer media types
An indexer MAY be limited to media types: any of `movie`, `show`, `album`, given as `media` on create and update and returned on list. An empty list (the default) means every type. Any other value SHALL be rejected with 400.

A release search for a movie, a show or an album SHALL skip the indexers whose media types leave that type out, before any of their search budget is spent. A free-text search with no type SHALL search every enabled indexer.

#### Scenario: Music only
- **WHEN** indexer A is used for `album` only and indexer B for every type, and a movie is searched
- **THEN** only B is queried

#### Scenario: Default
- **WHEN** an indexer has no media types set
- **THEN** it is searched for movies, shows and albums

#### Scenario: Unknown type
- **WHEN** an admin sets `media: ["books"]`
- **THEN** the request fails with 400 and nothing changes

#### Scenario: Free text
- **WHEN** an admin searches releases by text with no type
- **THEN** every enabled indexer is queried, whatever its media types
