## ADDED Requirements

### Requirement: An artist's match names the artist
Automatic matching of an artist SHALL only accept a MusicBrainz artist whose name, sort name or one of its aliases the tagged name gives first, or in another word order, ignoring case, accents and a leading "The". Matching by hand still offers every result.

#### Scenario: A search hit on another name
- **WHEN** artist "Pink" is matched and MusicBrainz's best hit is Pink Floyd
- **THEN** Pink Floyd is not taken

#### Scenario: A placeholder name
- **WHEN** artist "Artista desconhecido" is matched
- **THEN** no artist named otherwise is taken

#### Scenario: A guest in the tag
- **WHEN** artist "Pentatonix & Lang Lang" is matched
- **THEN** Pentatonix is taken
