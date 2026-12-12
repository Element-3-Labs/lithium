## ADDED Requirements

### Requirement: Where a page starts for keys and remotes
When a page opens with the keyboard or in TV mode, the web UI SHALL focus the page's starting point, never the Back button:

| Page | Starting point |
|---|---|
| Movie, episode | Play (or Resume, or Stream from… without an own copy) |
| Show, season | the next episode's Play, else the first episode |
| Album, playlist | Play |
| Artist | the first album |
| A title not on the person's servers | its main button |
| Home, library, Discover, person | the first tile |
| Music and Video hubs | the first library |
| Search | the search field |
| Calendar | today |
| Settings and server pages | the page's own starting point, else its first control |
| A page with nothing to start on | its first control, not Back |

Back and Forward SHALL return focus where it was. Mouse and touch users SHALL keep the title page's heading focused on arrival.

#### Scenario: A movie opens on Play
- **WHEN** a keyboard user opens a movie's page
- **THEN** its Play button is focused

#### Scenario: An artist opens on the first album
- **WHEN** a keyboard user opens an artist's page
- **THEN** the artist's first album is focused

#### Scenario: Back never keeps focus
- **WHEN** a keyboard user presses OK on Back and the page before has no remembered spot
- **THEN** focus goes to that page's starting point, not to Back

#### Scenario: A settings page's own start wins
- **WHEN** a keyboard user opens a settings page that marks its own starting point
- **THEN** that control is focused, not the settings section's first control
