# Spec Delta

## ADDED Requirements

### Requirement: Library indexers
Every library, folder or streaming, MAY choose the indexers it downloads from (`indexer_ids`: a list of indexer ids, or null for every indexer, the default). Unknown ids SHALL be rejected with 400.

Searches for a wanted title, automatic or on demand, SHALL query only its library's indexers, and among them only those used for the title's media type.

#### Scenario: Library limited to one indexer
- **WHEN** a movie library chooses indexer A only, and one of its wanted movies is searched
- **THEN** only A is queried, even though B is enabled

#### Scenario: Both settings
- **WHEN** a music library chooses indexers A and B, and A is used for movies and shows only
- **THEN** searches for its albums query only B

#### Scenario: Default
- **WHEN** a library has no indexer list
- **THEN** its searches use every enabled indexer used for its media type
