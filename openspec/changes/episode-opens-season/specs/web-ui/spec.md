## ADDED Requirements

### Requirement: An episode's tile opens its season
A tile that shows an episode as its show (in Continue watching, Recently added and other rows) SHALL open
that episode's season page, whose main button resumes the episode in progress or plays the first one not
watched. The tile's menu SHALL still act on the episode itself.

#### Scenario: An episode in Continue watching
- **WHEN** the person selects an episode of Breaking Bad they stopped in the middle of, in Continue watching
- **THEN** its season's page opens, and its main button reads "Resume S1 · E2 from …"
