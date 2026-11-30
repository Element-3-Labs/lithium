## ADDED Requirements

### Requirement: Library naming
A library MAY have its own movie and episode templates. A library without its own SHALL use the server's.

Templates SHALL support:
- the tokens `{title}`, `{show}`, `{year}`, `{season}`, `{episode}`, `{episodes}`, `{episode_title}`, `{quality}`, `{resolution}`, `{source}`, `{edition}`, `{tmdb}`, `{imdb}`, `{tvdb}` and `{tvmaze}`;
- the number of digits, as in `{season:1}`;
- optional sections in `[ ]`, kept only when every token inside has a value;
- the literals `{{`, `}}`, `[[` and `]]`.

Unknown tokens and unbalanced braces or brackets SHALL be refused.

The template preview SHALL say whether Lithium would recognise the sample movie or episode at the resulting path.

#### Scenario: Library layout
- **WHEN** a shows library's episode template is `{show}/{season}/E{episode} {episode_title}` and S01E02 of Breaking Bad is imported
- **THEN** it is saved as `Breaking Bad/01/E02 Cat's in the Bag.mkv`, and the scan matches it

#### Scenario: Optional parts and id hints
- **WHEN** the movie template is `{title}[ ({year})] {{tmdb-{tmdb}}}`
- **THEN** Dune (2021) is named `Dune (2021) {tmdb-438631}`

#### Scenario: Unrecognised layout
- **WHEN** an admin previews the episode template `{show}/{episode_title}`
- **THEN** the preview warns that Lithium wouldn't recognise the episode
