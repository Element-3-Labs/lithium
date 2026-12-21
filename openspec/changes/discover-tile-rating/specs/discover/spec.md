## MODIFIED Requirements

### Requirement: Discover rows
The app SHALL build Discover's rows itself from public sources, without asking servers for them. Each title SHALL carry its kind, its title-page reference, title, subtitle, poster and rating, and its tile SHALL show the rating on the artwork when it has one. Each title SHALL also say whether a server the person uses has it (`GET /items/lookup`) and the state of the person's request for it.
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

#### Scenario: The rating on the tile
- **WHEN** a row or a row's page lists a title its provider rates 7.4
- **THEN** its tile shows a star and "7.4" on the artwork's bottom-right corner, read out as "Rated 7.4 out of 10"

#### Scenario: No rating
- **WHEN** a title has no rating (no votes yet, an album, an artist)
- **THEN** its tile shows no rating
