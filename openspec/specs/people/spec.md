# people Specification

## Purpose
TBD - created by archiving change add-rich-metadata. Update Purpose after archive.

## Requirements

### Requirement: Cast and crew
Movies and shows SHALL carry credits:
- actors in billing order, with the character they play;
- directors, writers and creators.

Each person SHALL be stored once across all titles and providers. `GET /api/v1/items/{id}` SHALL include `credits`, each with the person id, name, role, character and a photo URL when one is known.

#### Scenario: Same actor in two movies
- **WHEN** two matched movies credit the same TMDB person
- **THEN** both credit lists point to the same person id

### Requirement: People pages
`GET /api/v1/people/{id}` SHALL return the person's name, photo URL, and the movies and shows crediting them that the caller can see, with their roles. Library access and kids profile limits apply. A person with no visible titles SHALL respond `404`.

`GET /api/v1/people/{id}/photo?width=` SHALL return the photo, downloaded on first request and cached, resized like item artwork.

#### Scenario: Kids profile and a person page
- **WHEN** a kids profile opens an actor who appears in a G movie and an R movie
- **THEN** only the G movie is listed
