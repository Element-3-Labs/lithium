# discover Specification

## Purpose
TBD - created by archiving change discover. Update Purpose after archive.

## Requirements

### Requirement: Discover rows
The app SHALL build Discover's rows itself from public sources, without asking servers for them. Each title SHALL carry its kind, its title-page reference, title, subtitle, poster and rating. Each title SHALL also say whether a server the person uses has it (`GET /items/lookup`) and the state of the person's request for it.
- Movies and shows SHALL come from TMDB with the key built into the app. Without one, there SHALL be no movie rows but a short note, and show rows SHALL come from TVmaze's schedule.
- Music SHALL come from ListenBrainz and needs no key.
- A row whose provider fails SHALL be left out; the other rows SHALL stay.
- Provider answers SHALL be kept in memory for 6 hours.

#### Scenario: Movie rows
- **WHEN** a person opens Discover → Movies
- **THEN** they see Trending this week, Popular, Best rated, In cinemas now and Coming soon, in that order

#### Scenario: A title that is here
- **WHEN** a row lists a movie that one of the person's servers has
- **THEN** its tile says "In your library", and opening it shows the normal title page

#### Scenario: No TMDB key
- **WHEN** the app was built without a TMDB key
- **THEN** Movies shows a note, and Shows lists "Airing now" and "Season premieres" from TVmaze

#### Scenario: A provider down
- **WHEN** ListenBrainz's trending albums can't be reached
- **THEN** that row is left out and Top artists and Fresh releases still show

### Requirement: Genres
Movies and shows SHALL offer TMDB's genres as pills. Choosing one SHALL limit every row to that genre.

#### Scenario: Choosing a genre
- **WHEN** a person chooses "Comedy" on Discover → Movies
- **THEN** every row lists comedies

### Requirement: For you
Discover SHALL add "Because you watched X" rows with TMDB recommendations for up to three movies or shows the person watched lately on their servers (`GET /me/continue` and `GET /home`). Titles already here SHALL be left out.

#### Scenario: Recommendations from one's own titles
- **WHEN** Rita is in the middle of "The Matrix"
- **THEN** her Movies page starts with "Because you watched The Matrix"

### Requirement: Kids profiles
For a person with an age limit, movie and show rows SHALL only list titles whose certification is at or below the age, and the not-here view SHALL not show other titles. Unrated titles SHALL be hidden. Music SHALL be unchanged.

#### Scenario: Age-filtered rows
- **WHEN** a 10-year-old's profile opens Discover → Movies
- **THEN** TMDB is asked for titles certified PG at most, and a PG-13 or unrated title isn't listed

### Requirement: Titles that aren't here
Opening a discovered title SHALL open its title page. When no server has it, the page SHALL show its details, fetched by the app: poster, backdrop, overview, genres, runtime, scores and cast, or an artist's albums. People who may ask SHALL see a Request button that sends `POST /requests` to a server that lets them ask. For shows, the TVmaze id SHALL be found from the TheTVDB or IMDb id with TVmaze's lookup. A title already asked for SHALL show the request's state instead. People who may not ask SHALL see the details without the button.

#### Scenario: Request from Discover
- **WHEN** a person opens an album from Discover that no server has, and requests it
- **THEN** the request is listed under Requests

#### Scenario: Show from TMDB
- **WHEN** a person requests the show `thetvdb-81189`
- **THEN** the request carries its TVmaze id, 169
