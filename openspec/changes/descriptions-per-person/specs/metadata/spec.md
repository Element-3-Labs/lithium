## ADDED Requirements

### Requirement: Descriptions in each person's language
The server SHALL show each person titles, summaries and taglines of movies, shows, seasons and episodes in their "Language of descriptions" (`content_language`) when the metadata provider has a translation in it, and in the server's metadata language otherwise. Every route that returns items to a person SHALL do so. A person with no language set SHALL get the server's language.

The server SHALL fetch the translations in the background, only for languages someone chose: at start, when a person changes their language, and after titles are matched or refreshed. It SHALL fetch a title's translation once per language until its metadata is refreshed. Without a TMDB key it SHALL fetch nothing.

#### Scenario: A French speaker
- **WHEN** a person's language is `fr-FR` and the server's is `en-US`, and TMDB has a French summary for a movie
- **THEN** that person gets the French title and summary of the movie, and another person with no language set gets the English ones

#### Scenario: No translation
- **WHEN** TMDB has no French summary for an episode
- **THEN** the French speaker gets the server's summary for it

#### Scenario: A new language
- **WHEN** a person sets their language to `de-DE`
- **THEN** the server fetches German translations of the library in the background, and the person sees them as they come
