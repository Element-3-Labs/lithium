## ADDED Requirements

### Requirement: Endless lists
Lists of titles that come in pages SHALL load the next page as the person nears their end: the library grid, Search, Home sections expanded with "Show all", Discover search results and row pages, and a server's Matches. The end of such a list SHALL also offer a "Load more" button, so keyboards and remotes can always reach the next page. While a page loads the list SHALL say so, and a page that fails SHALL show "Try again" rather than stop silently. A list SHALL never load the same page twice at once.

#### Scenario: Scrolling Search
- **WHEN** a search matches more titles than the first page holds and the person scrolls down
- **THEN** the next titles appear below without a click

#### Scenario: A page fails
- **WHEN** the next page can't be loaded
- **THEN** the list says so and offers "Try again", which asks for the same page
