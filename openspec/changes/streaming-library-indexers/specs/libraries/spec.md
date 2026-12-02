## ADDED Requirements

### Requirement: Streaming library indexers
A streaming library SHALL search either every enabled indexer or only the indexers chosen for it. "Every enabled indexer" is the default, and it includes indexers added later. A folder library SHALL have no indexer choice.

The choice SHALL limit:
- the availability checks for the library's titles;
- the searches made when one of its titles is played or kept;
- the titles RSS adds to it: a release adds a title to the library only when it comes from one of the library's indexers.

`indexer_ids` on a library SHALL be null (all) or a list of existing indexer ids. An unknown id SHALL be refused with `400`. A removed indexer SHALL leave every library's list. A library whose list is empty, or holds no enabled indexer, SHALL search nothing, and its checks SHALL wait without counting as misses.

#### Scenario: Only one site
- **WHEN** a streaming library is set to search only the site "A", while feeds "B" and "C" are also enabled
- **THEN** its titles' availability checks and plays search only "A", and other streaming libraries still search all three

#### Scenario: RSS respects the choice
- **WHEN** the RSS from feed "B" names a movie, and a streaming movies library is limited to site "A"
- **THEN** that library doesn't get the movie, and a streaming movies library on all indexers does

#### Scenario: Chosen indexer removed
- **WHEN** the only indexer a library chose is removed
- **THEN** the library's list is empty, its checks wait, and its dialog says it has no indexer to search

#### Scenario: Unknown indexer
- **WHEN** a library is saved with `indexer_ids: [999]` and there is no indexer 999
- **THEN** the request is refused with `400`
