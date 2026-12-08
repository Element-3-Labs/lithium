## ADDED Requirements

### Requirement: One source for design tokens
The design tokens (colours, type scale, radii, spacing, component sizes, motion durations, the TV scale) SHALL live in one shared package that the Apple TV app builds its theme from. The web UI SHALL keep its CSS variables, and a test SHALL fail when they differ from the shared tokens.

#### Scenario: A colour changes
- **WHEN** the accent colour changes in `styles.css` but not in the tokens package
- **THEN** the web test suite fails

### Requirement: Apple TV surfaces follow the artwork
The Apple TV app SHALL derive its ground, surface, raised and border colours from the featured artwork's palette with the web's OKLab mixes (surface = ground 88% + white 6%, raised 82% + 10%, border 80% + 12%), easing to new colours over 200 ms. A focused tile SHALL be featured after 120 ms and cleared 400 ms after focus leaves.

#### Scenario: Default ground
- **WHEN** nothing is featured
- **THEN** the surfaces are #1f2023, #27282a and #2b2c2f on the #141518 ground, as on the web

#### Scenario: Sweeping a row
- **WHEN** focus moves across several tiles faster than 120 ms each
- **THEN** only the tile where focus stops tints the page and shows its backdrop

### Requirement: Apple TV shell matches the web's TV layout
Signed-in pages of the Apple TV app SHALL show the web's sidebar at 14.5rem × 1.5: the logo and "Lithium" wordmark, the Explore row (Search, Discover, Calendar, and Requests when the person can request), Home, the libraries and Playlists in the order the person arranged on the server, and the user menu. The main column SHALL be capped at 1600 points with the web's padding, and every page but Home SHALL start with "Back". Connect, sign-in, profiles and the player SHALL show no sidebar.

#### Scenario: Arranged sidebar
- **WHEN** a person moved a library above Home on the web
- **THEN** the Apple TV sidebar lists that library above Home

#### Scenario: Menu exits only from Home
- **WHEN** a library page is open and Menu is pressed
- **THEN** the app goes back; pressed on Home, it leaves the app

### Requirement: TV apps contain no server administration
The TV apps SHALL offer no server administration: no `/server/*` pages and no "Servers you manage" entries, even for the server's owner. Server administration stays in the web UI and the desktop app.

#### Scenario: Owner on Apple TV
- **WHEN** the server's owner opens the user menu on Apple TV
- **THEN** it lists Switch profile, Settings, Customize the sidebar, Your other apps, Request a feature and Declare an issue, and no server

### Requirement: Apple TV tiles and rows match the web
Poster tiles SHALL match the web's PosterTile in TV mode: the frame scales 1.05 over 200 ms on focus, with a 3 px accent ring 3 px outside it, the poster-lift shadow, the watched check or unwatched count, the 4 px resume bar, and the 2:3, 1:1 and 16:9 shapes. Rows SHALL be 10rem tiles 1.5rem apart that bleed to the screen edges, with tiles less than 98% visible dimmed to 35%. Motion SHALL be off when the system asks for reduced motion.

#### Scenario: Focus a tile
- **WHEN** focus lands on a poster
- **THEN** its frame grows to 105% with the accent ring, and its backdrop fades in behind the page

### Requirement: Navigation sound on Apple TV
The Apple TV app SHALL play the web's navigation tick (a 50 ms sine falling from 1400 to 900 Hz) when focus moves, at most once per 30 ms, unless the device's "Navigation sound" preference is off. It SHALL be on by default.

#### Scenario: Moving along a row
- **WHEN** focus moves from one tile to the next
- **THEN** one soft tick plays
