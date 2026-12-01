## ADDED Requirements

### Requirement: Calendar for everyone
Every signed-in person SHALL have a Calendar page in the main navigation. It shows one week (Monday to Sunday) of movie releases and TV and streaming episode air dates from the metadata providers, as a quick look rather than a gallery: a strip of seven day columns that slides left and right (by touch, trackpad, or by moving focus), opening on today, today marked. Each column reaches the bottom of the window and scrolls on its own; it lists compact entries: a small cover, the title, then what comes out. A day with nothing says so.
- An episode entry SHALL say which episode airs ("S02E01 · Title"), and how many more air that day ("+ 2 more").
- A movie entry SHALL say "In cinemas", on its first release date (TMDB's lists give no digital or disc dates).

The page SHALL open on the current week with **Only my libraries** on: only titles that one of the person's servers has and that they may see. Switching it off SHALL list everything coming out, at most 40 titles per day, movies and shows taking turns, each most popular first. The choice SHALL be remembered on the device.

The person SHALL be able to:
- go to the previous or next week, and back to this week;
- show movies, shows or both;
- filter by genre and by network.

With the arrow keys (or a D-pad), Left and Right SHALL move to the neighbouring day, on its title at the same height; a day with nothing SHALL take focus itself, so every day can be reached. Right from Sunday SHALL open the next week with focus on Monday (its first title, or the day), and Left from Monday SHALL open the previous week with focus on Sunday (its first title, or the day). A new week SHALL slide in from that side, and the strip SHALL scroll smoothly, unless the person asks for reduced motion.

The week, kind and toggle SHALL be in the page address, so Back returns to the same view. Without a TMDB key, movies SHALL be left out with the same note Discover shows. Everything SHALL work with a D-pad.

#### Scenario: A show from my library airs this week
- **WHEN** a person's server has a show whose next episode airs on Thursday
- **THEN** Calendar, as it opens, lists that show on Thursday with the episode code and title

#### Scenario: Everything coming out
- **WHEN** a person switches Only my libraries off
- **THEN** the week also lists titles no server has, and the setting is still off the next time they open Calendar on that device

#### Scenario: Nothing from my libraries
- **WHEN** no title from the person's libraries has a release in the week
- **THEN** Calendar still shows the week, each day saying Nothing, with a line that says so and offers to show everything

#### Scenario: Past the last day
- **WHEN** a person on Sunday presses Right
- **THEN** next week opens with focus on Monday's first title, or on Monday itself when it has none

#### Scenario: Another week
- **WHEN** a person goes to next week and then opens a title and comes back
- **THEN** Calendar still shows next week with the same filters

### Requirement: Calendar entries
Each entry SHALL open the title page, which for a title that isn't here shows its details, trailer and "Request to add". An entry SHALL mark a title that is "In your library" or "Requested" (a colored dot, with that text for screen readers and on hover). Its menu (right-click or long press) SHALL offer "Request to add" when the person may request on some server and the title is neither here nor requested.

#### Scenario: Request from the calendar
- **WHEN** a person long-presses a movie coming out on Friday that no server has, and chooses Request to add
- **THEN** the request dialog opens for that movie, and after the request its entry is marked Requested

### Requirement: Which titles are here
`POST /api/v1/items/present` SHALL take a list of up to 1000 titles, each with a kind and one or more provider ids (`tmdb`, `imdb`, `thetvdb`, `tvmaze`, `musicbrainz`). It SHALL answer a list of booleans in the same order: `true` when the caller can see an item of that kind carrying any of those ids, under the same rules as `GET /items/lookup` (library access and age limit). More than 1000 titles SHALL be refused with `400`. A title with no id SHALL be `false`.

#### Scenario: Several titles at once
- **WHEN** a person asks about a movie their server has, one it doesn't have, and a show it has under its TheTVDB id only
- **THEN** the answer is `[true, false, true]`

#### Scenario: A library they can't see
- **WHEN** the only copy of a title is in a library the person has no access to
- **THEN** that title is `false`

#### Scenario: Too many
- **WHEN** a client sends 1001 titles
- **THEN** the server responds `400`
